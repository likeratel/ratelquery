import { useCallback, useEffect, useMemo, useState } from "react"
import { copyToClipboard } from "../../components/grid/clipboard"
import {
  ResultGrid,
  type GridLayout,
  type GridSelection,
  type RowSelectionUpdate,
} from "../../components/grid/ResultGrid"
import type { MenuItem } from "../../components/ui/Menu"
import { itemsJsonLabel, itemsJsonText, shownItems } from "../../lib/dynamoCopy"
import type { KeySchema, Page } from "../../lib/dynamo"
import {
  changesUnder,
  inlineEditType,
  itemEdit,
  withPendingValues,
  type DynamoEdits,
} from "../../lib/dynamoEdits"
import { columnInfos, itemCells, itemColumns } from "../../lib/dynamoView"
import { exportViewOf, itemExportLayout } from "../../lib/exportScopes"
import type { DisplayRow } from "../../lib/gridEdits"
import type { Cell } from "../../lib/mysql"
import type { RowSelection } from "../../lib/rowSelection"
import type { ItemsExportView } from "./DynamoExportMenu"

const MISSING: Cell = { t: "str", v: "" }
const EMPTY_PLACEHOLDER = () => ""
const EDITOR_HINT =
  "Strings are saved as typed. Numbers must be valid; booleans take true or false."

interface ItemsGridProps {
  page: Page
  schema: KeySchema | null
  selected: number | null
  /**
   * Identity of the grid within its tab (`${tabId}:...`): pages with the same attribute names
   * keep the column widths, order and hidden columns the user chose.
   */
  gridKey: string
  /** Changes whenever a new page arrives, so the grid remounts unsorted. */
  runKey: string
  /** Pending inline edits; their values are shown in place and marked as changed. */
  edits: DynamoEdits
  /** False while edits are being applied or the key schema is unknown. */
  editable: boolean
  onSelect: (index: number) => void
  /** Stages a typed value; returns an error message to keep the cell editor open. */
  onCommit: (index: number, attribute: string, text: string) => string | null
  /** Double-click or Enter on a cell that only the JSON item editor can change. */
  onOpenEditor: (index: number) => void
  /** Reports the attributes and sort on screen for the export; null once the grid is gone. */
  onExportViewChange?: (view: ItemsExportView | null) => void
  /** Checked items, by page index; the focused one (`selected`) is what the side panel shows. */
  rowSelection: RowSelection
  onRowSelectionChange: RowSelectionUpdate
  /** Reports what the toolbar's Copy menu copies from; null once the grid is gone. */
  onCopySourceChange?: (source: ItemsCopySource | null) => void
}

/** What the grid shows, for copying from outside it (the toolbar). */
export interface ItemsCopySource {
  rows: readonly DisplayRow[]
  columnNames: readonly string[]
  layout: GridLayout | null
  /** Column of the focused cell, by original index. */
  col: number
}

/** The "Copy items as JSON" menu item for `indexes` (page indexes, in screen order). */
export function copyItemsJsonItem(count: number, copy: () => void): MenuItem {
  return {
    id: "copy-items-json",
    label: itemsJsonLabel(count),
    disabled: count === 0,
    title: "Whole items as plain JSON, every attribute included",
    onSelect: copy,
  }
}

/** Copies the items at `indexes` as the grid shows them, as plain JSON. */
export function copyItemsJson(
  page: Page,
  indexes: readonly number[],
  edits: DynamoEdits,
  schema: KeySchema | null,
): void {
  const items = shownItems(page.items, indexes, edits, schema)
  if (items.length > 0) copyToClipboard(itemsJsonText(items))
}

/**
 * Grid of one page: top-level attributes as columns, keys first. Scalar attributes (S, N, BOOL,
 * missing) are edited in place; the rest open the item editor.
 */
export function ItemsGrid(props: ItemsGridProps) {
  const { page, schema, selected, gridKey, runKey, edits, editable } = props
  const { onSelect, onCommit, onOpenEditor, onExportViewChange, onCopySourceChange } = props
  const [col, setCol] = useState(0)
  const columns = useMemo(() => itemColumns(page.items, schema), [page.items, schema])
  const infos = useMemo(() => columnInfos(columns), [columns])
  const rows = useMemo(
    () =>
      page.items.map((item, index): DisplayRow => {
        const edit = itemEdit(edits, item, schema)
        return {
          ref: { kind: "existing", index },
          cells: itemCells(withPendingValues(item, edit), columns),
          changed: columns.map((column) => changesUnder(edit, [column.name]).length > 0),
          deleted: false,
        }
      }),
    [page.items, columns, edits, schema],
  )
  // Seeds column widths from the loaded values, so staging an edit doesn't re-measure.
  const sourceRows = useMemo(
    () => page.items.map((item) => itemCells(item, columns).map((c) => c ?? MISSING)),
    [page.items, columns],
  )
  const select = useCallback(
    (next: GridSelection) => {
      setCol(next.col)
      onSelect(next.row)
    },
    [onSelect],
  )
  const canEditCell = useCallback(
    ({ row, col }: GridSelection) => {
      const column = columns[col]
      const item = page.items[row]
      return Boolean(column && item) && inlineEditType(item[column.name], column.key) !== null
    },
    [columns, page.items],
  )
  const openEditor = useCallback(({ row }: GridSelection) => onOpenEditor(row), [onOpenEditor])
  // A stable value: the grid scrolls to the selection whenever it changes, which would undo
  // the jump to the top that a new sort makes.
  const lastCol = infos.length - 1
  const selection = useMemo(
    () => (selected !== null ? { row: selected, col: Math.min(col, lastCol) } : null),
    [selected, col, lastCol],
  )
  const [layout, setLayout] = useState<GridLayout | null>(null)
  useEffect(() => {
    if (!layout || !onExportViewChange) return
    const names = columns.map((column) => column.name)
    onExportViewChange({ ...exportViewOf(layout), layout: itemExportLayout(names, layout) })
  }, [layout, columns, onExportViewChange])
  useEffect(() => () => onExportViewChange?.(null), [onExportViewChange])
  useEffect(() => {
    const columnNames = columns.map((column) => column.name)
    onCopySourceChange?.({ rows, columnNames, layout, col: selection?.col ?? 0 })
  }, [rows, columns, layout, selection, onCopySourceChange])
  useEffect(() => () => onCopySourceChange?.(null), [onCopySourceChange])
  const rowMenuItems = useCallback(
    (targets: readonly number[]) => [
      copyItemsJsonItem(targets.length, () => copyItemsJson(page, targets, edits, schema)),
    ],
    [page, edits, schema],
  )
  const commit = useCallback(
    (row: DisplayRow, col: number, text: string) =>
      row.ref.kind === "existing"
        ? onCommit(row.ref.index, columns[col].name, text)
        : "New items are added with New item",
    [onCommit, columns],
  )

  return (
    <ResultGrid
      key={`${runKey}:${infos.length}`}
      widthKey={gridKey}
      resultKey={runKey}
      onLayoutChange={setLayout}
      columns={infos}
      sourceRows={sourceRows}
      rows={rows}
      editable={editable}
      selection={selection}
      onSelect={select}
      onCommit={editable ? commit : undefined}
      canEditCell={canEditCell}
      onEditUnavailable={openEditor}
      editorHint={EDITOR_HINT}
      insertPlaceholder={EMPTY_PLACEHOLDER}
      rowSelection={props.rowSelection}
      onRowSelectionChange={props.onRowSelectionChange}
      rowMenuItems={rowMenuItems}
    />
  )
}
