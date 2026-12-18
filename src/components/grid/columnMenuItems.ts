import {
  defaultView,
  isDefaultView,
  isLastVisible,
  setColumnHidden,
  showAllColumns,
  sortBy,
  type GridView,
} from "../../lib/gridView"
import type { ColumnInfo } from "../../lib/mysql"
import type { MenuItem } from "../ui/Menu"

export type ViewUpdate = (change: (view: GridView) => GridView) => void

interface ColumnListOptions {
  columns: readonly ColumnInfo[]
  view: GridView
  onChange: ViewUpdate
}

/**
 * The column checklist in screen order (hidden columns where they would be), then Show all and
 * Reset. The last column on screen can't be unchecked.
 */
export function columnListItems({ columns, view, onChange }: ColumnListOptions): MenuItem[] {
  const checks: MenuItem[] = view.order.map((col, index) => {
    const shown = !view.hidden.has(col)
    const last = shown && isLastVisible(view, col)
    return {
      id: `column-${col}`,
      label: columns[col]?.name ?? `Column ${col + 1}`,
      checked: shown,
      keepOpen: true,
      separatorBefore: index === 0,
      disabled: last,
      title: last ? "At least one column stays visible" : undefined,
      onSelect: () => onChange((current) => setColumnHidden(current, col, shown)),
    }
  })
  return [
    ...checks,
    {
      id: "show-all-columns",
      label: "Show all columns",
      separatorBefore: true,
      disabled: view.hidden.size === 0,
      onSelect: () => onChange(showAllColumns),
    },
    {
      id: "reset-columns",
      label: "Reset columns and sort",
      hint: "Original order, every column, unsorted",
      disabled: isDefaultView(view),
      onSelect: () => onChange((current) => defaultView(current.order.length)),
    },
  ]
}

/** Menu of a right-clicked header: its sort and hide items above the column list. */
export function headerMenuItems(options: ColumnListOptions & { col: number }): MenuItem[] {
  const { view, col, onChange } = options
  const dir = view.sort?.col === col ? view.sort.dir : null
  const own: MenuItem[] = [
    {
      id: "sort-asc",
      label: "Sort ascending",
      disabled: dir === "asc",
      onSelect: () => onChange((current) => sortBy(current, col, "asc")),
    },
    {
      id: "sort-desc",
      label: "Sort descending",
      disabled: dir === "desc",
      onSelect: () => onChange((current) => sortBy(current, col, "desc")),
    },
    {
      id: "sort-clear",
      label: "Clear sort",
      disabled: view.sort === null,
      onSelect: () => onChange((current) => ({ ...current, sort: null })),
    },
    {
      id: "hide-column",
      label: "Hide column",
      separatorBefore: true,
      disabled: isLastVisible(view, col),
      onSelect: () => onChange((current) => setColumnHidden(current, col, true)),
    },
  ]
  return [...own, ...columnListItems(options)]
}
