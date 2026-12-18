import type { DynamoExportRequest } from "./dynamo"
import type { DisplayRow } from "./gridEdits"
import { hasColumnChanges, type GridLayout } from "./gridView"
import type { ColumnInfo, ExportColumn } from "./mysql"

/** One "what to export" entry of an export menu. */
export interface ExportScopeOption<S extends string = string> {
  id: S
  label: string
  hint: string
  disabled?: boolean
  /** Explains why a disabled entry is off. */
  title?: string
}

/** How the grid differs from the result, which the export follows ("as shown"). */
export interface ExportView {
  /** Rows are sorted on screen. Exports that read the data again can't keep that order. */
  sorted: boolean
  /** Columns are hidden or moved; every export writes the columns on screen, in that order. */
  columnsChanged: boolean
  /** Some columns are hidden (not just moved). */
  hiddenColumns: boolean
}

export const UNCHANGED_VIEW: ExportView = {
  sorted: false,
  columnsChanged: false,
  hiddenColumns: false,
}

export function exportViewOf(layout: GridLayout | null): ExportView {
  if (!layout) return UNCHANGED_VIEW
  return {
    sorted: layout.view.sort !== null,
    columnsChanged: hasColumnChanges(layout.view),
    hiddenColumns: layout.view.hidden.size > 0,
  }
}

const SORT_NOT_APPLIED = "sort not applied"

function joinNotes(notes: readonly string[]): string {
  return notes.map((note) => ` · ${note}`).join("")
}

/** Notes on a full MySQL export: it re-runs the statement, keeping the columns but not the sort. */
function rerunNotes(view: ExportView): string {
  return joinNotes([
    ...(view.columnsChanged ? ["shown columns"] : []),
    ...(view.sorted ? [SORT_NOT_APPLIED] : []),
  ])
}

/**
 * Notes on a DynamoDB export, which reads every page: hidden columns stay out and the shown
 * ones lead, but attributes only other pages have are written too, and the sort isn't kept.
 */
function itemNotes(view: ExportView): string {
  const columns = view.hiddenColumns
    ? ["hidden columns left out"]
    : view.columnsChanged
      ? ["shown columns first"]
      : []
  return joinNotes([...columns, ...(view.sorted ? [SORT_NOT_APPLIED] : [])])
}

/** Rows of a MySQL result: what is loaded, or the full result (single statement runs only). */
export function rowExportScopes(
  rowCount: number,
  allowFull: boolean,
  view: ExportView = UNCHANGED_VIEW,
): ExportScopeOption<"visible" | "full">[] {
  const asShown = view.sorted || view.columnsChanged ? " · as shown" : ""
  return [
    {
      id: "visible",
      label: "Visible rows",
      hint: `${rowCount.toLocaleString()} loaded${asShown}`,
    },
    {
      id: "full",
      label: "Full result",
      hint: allowFull
        ? `Re-runs without the row limit${rerunNotes(view)}`
        : "Single statement only",
      disabled: !allowFull,
      title: allowFull ? undefined : "Run a single statement to export its full result",
    },
  ]
}

/** Items of a DynamoDB request: the backend follows every page of it. */
export function itemExportScopes(
  request: DynamoExportRequest,
  view: ExportView = UNCHANGED_VIEW,
): ExportScopeOption<"all">[] {
  const verb = "scan" in request ? "Scans" : "Queries"
  return [
    {
      id: "all",
      label: "All matching items",
      hint: `${verb} every page, not just this one${itemNotes(view)}`,
    },
  ]
}

/**
 * Columns a MySQL export writes: the ones on screen, left to right, or undefined (every column
 * in result order) when the grid shows them all as they came.
 */
export function resultExportColumns(
  columns: readonly ColumnInfo[],
  layout: GridLayout | null,
): ExportColumn[] | undefined {
  if (!layout || !hasColumnChanges(layout.view)) return undefined
  return layout.columns.flatMap((index) => {
    const column = columns[index]
    return column ? [{ index, name: column.name }] : []
  })
}

/** How a DynamoDB export arranges attributes: these first, in order, and these left out. */
export interface ItemExportLayout {
  order: string[]
  exclude: string[]
}

/**
 * The grid's columns as a DynamoDB export layout: the shown attributes first, in screen order,
 * and the hidden ones left out. The export reads every page, so attributes the page on screen
 * doesn't have still go out after these. Undefined when the grid shows the columns as they came.
 */
export function itemExportLayout(
  names: readonly string[],
  layout: GridLayout | null,
): ItemExportLayout | undefined {
  if (!layout || !hasColumnChanges(layout.view)) return undefined
  const named = (indexes: Iterable<number>) =>
    [...indexes].flatMap((index) => (names[index] === undefined ? [] : [names[index]]))
  return { order: named(layout.columns), exclude: named(layout.view.hidden) }
}

/**
 * Indexes of the loaded result rows in screen order, for exporting the visible rows as sorted.
 * Rows still to be inserted aren't part of the result and are left out. Undefined when the grid
 * isn't sorted, so the rows export in their own order.
 */
export function loadedRowOrder(
  rows: readonly DisplayRow[],
  layout: GridLayout | null,
): number[] | undefined {
  if (!layout || layout.view.sort === null) return undefined
  const loaded = (index: number): number[] => {
    const ref = rows[index]?.ref
    return ref?.kind === "existing" ? [ref.index] : []
  }
  const ordered = layout.rowOrder.flatMap(loaded)
  // A row the order doesn't know (it was taken before the rows changed) still goes out, last.
  const seen = new Set(ordered)
  const rest = rows.flatMap((_, index) => loaded(index)).filter((index) => !seen.has(index))
  return [...ordered, ...rest]
}
