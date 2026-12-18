import { CircleSlash, Plus, Trash2 } from "lucide-react"
import { useCallback, useMemo, useState } from "react"
import { copyToClipboard } from "../../components/grid/clipboard"
import { CopyMenu } from "../../components/grid/CopyMenu"
import { ResultGrid, type GridLayout, type GridSelection } from "../../components/grid/ResultGrid"
import { NULL_INPUT, parseCellInput } from "../../lib/cellEdit"
import { gridCopyText, type GridCopyKind } from "../../lib/gridCopy"
import {
  addInsert,
  displayRows,
  EMPTY_EDITS,
  restoresRows,
  setCellEdit,
  setInsertValue,
  toggleRowsDelete,
  type DisplayRow,
  type EditTargetResult,
  type GridEdits,
} from "../../lib/gridEdits"
import { inScreenOrder, positionsOf } from "../../lib/gridView"
import type { RowsResult } from "../../lib/mysql"
import {
  clearSelection,
  copyTargetRows,
  EMPTY_ROW_SELECTION,
  retainRows,
  selectAll,
  selectOnly,
  type RowSelection,
} from "../../lib/rowSelection"
import { useTabsStore } from "../../state/tabsStore"
import { ResultExportMenu } from "./ExportMenu"
import { PendingBar } from "./PendingBar"
import { ResultMeta } from "./ResultMeta"
import { addedLimitFor, useRunGuardStore } from "./runGuard"
import { showToast } from "../../components/ui"

interface RowsViewProps {
  tabId: string
  connectionId: string
  /** The tab's run counter; a new run remounts the grid. */
  runId: number
  index: number
  result: RowsResult
  edit: EditTargetResult
  /** Pending edits of this result. */
  edits: GridEdits | undefined
  applying: boolean
  /** Full export re-runs the statement, so it is only offered for single-statement runs. */
  allowFull: boolean
  /** Database the result was read from. */
  database: string | null
}

export function RowsView(props: RowsViewProps) {
  const { tabId, connectionId, runId, index, result, edit, applying } = props
  const updateEdits = useTabsStore((s) => s.updateEdits)
  const addedLimit = useRunGuardStore((s) => addedLimitFor(s.limitedByTab[tabId], index))
  const edits = props.edits ?? EMPTY_EDITS
  const rows = useMemo(
    () => displayRows(result.rows, result.columns.length, edits),
    [result, edits],
  )
  const [selection, setSelection] = useState<GridSelection | null>(null)
  const [storedRowSelection, setRowSelection] = useState<RowSelection>(EMPTY_ROW_SELECTION)
  // Columns and row order on screen; copies and exports follow them.
  const [layout, setLayout] = useState<GridLayout | null>(null)
  // Removing an inserted row shortens the rows; drop selected indexes that no longer exist.
  const rowSelection = retainRows(storedRowSelection, rows.length)
  if (rowSelection !== storedRowSelection) setRowSelection(rowSelection)
  const target = edit.editable ? edit.target : null
  const selectedRow = selection ? rows[selection.row] : undefined

  const commit = useCallback(
    (row: DisplayRow, col: number, text: string): string | null => {
      if (!target) return "This result is read only"
      const schemaColumn = target.schemaColumns[col]
      const column = {
        name: schemaColumn.name,
        typeName: schemaColumn.typeName,
        nullable: schemaColumn.nullable,
      }
      const original = row.ref.kind === "existing" ? result.rows[row.ref.index][col] : undefined
      const parsed = parseCellInput(text, column, original)
      if (!parsed.ok) return parsed.error
      const ref = row.ref
      updateEdits(tabId, index, (current) =>
        ref.kind === "existing"
          ? setCellEdit(current, result.rows, ref.index, col, parsed.cell)
          : setInsertValue(current, ref.id, col, parsed.cell),
      )
      return null
    },
    [target, result.rows, updateEdits, tabId, index],
  )

  // Checked rows first, else the focused one, the same rows a copy acts on.
  const deleteTargets = copyTargetRows(rowSelection, selectedRow ? (selection?.row ?? null) : null)
    .map((i) => rows[i])
    .filter((row): row is DisplayRow => row !== undefined)
  const restoring = restoresRows(deleteTargets)

  const toggleDelete = () => {
    if (deleteTargets.length === 0) {
      showToast({ tone: "info", message: "Select rows to delete" })
      return
    }
    // Removing an inserted row shifts the inserted rows after it, so index-based selection
    // and focus would land on other rows.
    if (deleteTargets.some((row) => row.ref.kind === "insert")) {
      setRowSelection(EMPTY_ROW_SELECTION)
      setSelection(null)
    }
    updateEdits(tabId, index, (current) => toggleRowsDelete(current, deleteTargets))
  }

  const addRow = () => {
    updateEdits(tabId, index, (current) => addInsert(current, crypto.randomUUID()))
    // Select the new row too, so Delete acts on it rather than on rows picked before.
    setSelection({ row: rows.length, col: 0 })
    setRowSelection(selectOnly(rows.length))
  }

  const setNull = () => {
    if (!selection || !selectedRow || selectedRow.deleted) return
    const error = commit(selectedRow, selection.col, NULL_INPUT)
    if (error) showToast({ tone: "error", message: error })
  }

  const placeholder = useCallback(
    (col: number) => (target?.schemaColumns[col]?.isAutoIncrement ? "auto" : "default"),
    [target],
  )

  const copy = (kind: GridCopyKind) => {
    const targets = copyTargetRows(rowSelection, selection?.row ?? null)
    const text = gridCopyText(kind, {
      rows,
      columnNames: result.columns.map((column) => column.name),
      targetRows: layout
        ? inScreenOrder(targets, positionsOf(layout.rowOrder, rows.length))
        : targets,
      cell: selection,
      columns: layout?.columns,
    })
    if (text !== null) copyToClipboard(text)
  }
  const selectedCount = rowSelection.rows.size

  const selectedNullable = selection
    ? (target?.schemaColumns[selection.col]?.nullable ?? false)
    : false

  return (
    <div className="rows-view">
      <div className="result-toolbar">
        <ResultMeta result={result} runKey={`${tabId}:${runId}`} />
        {addedLimit !== null && (
          <span
            className="badge"
            title="Added to the executed statement by Settings › Queries. The editor text is unchanged."
          >
            LIMIT {addedLimit.toLocaleString()} added
          </span>
        )}
        <span className="result-toolbar__spacer" />
        {selectedCount > 0 && (
          <span className="result-toolbar__selection" aria-live="polite">
            {selectedCount.toLocaleString()} {selectedCount === 1 ? "row" : "rows"} selected
          </span>
        )}
        {target ? (
          <div className="result-toolbar__group" aria-label="Edit rows">
            <button type="button" className="q-button q-button--ghost" onClick={addRow}>
              <Plus size={12} strokeWidth={2.2} />
              Add row
            </button>
            <button type="button" className="q-button q-button--ghost" onClick={toggleDelete}>
              <Trash2 size={12} strokeWidth={2.2} />
              {deleteLabel(restoring, deleteTargets.length)}
            </button>
            <button
              type="button"
              className="q-button q-button--ghost"
              disabled={!selectedRow || selectedRow.deleted || !selectedNullable}
              onClick={setNull}
              title={`Same as typing ${NULL_INPUT} in the cell`}
            >
              <CircleSlash size={12} strokeWidth={2.2} />
              Set NULL
            </button>
          </div>
        ) : (
          !edit.editable && (
            <span className="result-toolbar__readonly" title={edit.reason}>
              Read only
            </span>
          )
        )}
        <CopyMenu
          targetCount={
            copyTargetRows(rowSelection, selectedRow ? (selection?.row ?? null) : null).length
          }
          hasCell={selectedRow !== undefined}
          selection={{ selected: selectedCount, total: rows.length }}
          onCopy={copy}
          onSelectAll={() => setRowSelection(selectAll(rows.length))}
          onClearSelection={() => setRowSelection(clearSelection())}
        />
        <ResultExportMenu
          connectionId={connectionId}
          result={result}
          allowFull={props.allowFull}
          database={props.database}
          rows={rows}
          layout={layout}
        />
      </div>
      <ResultGrid
        key={`${runId}-${index}`}
        widthKey={`${tabId}:${index}`}
        resultKey={String(runId)}
        onLayoutChange={setLayout}
        columns={result.columns}
        sourceRows={result.rows}
        rows={rows}
        editable={target !== null}
        selection={selection}
        onSelect={setSelection}
        onCommit={target ? commit : undefined}
        insertPlaceholder={placeholder}
        rowSelection={rowSelection}
        onRowSelectionChange={setRowSelection}
      />
      <PendingBar tabId={tabId} index={index} edits={props.edits} applying={applying} />
    </div>
  )
}

function deleteLabel(restoring: boolean, count: number): string {
  const verb = restoring ? "Restore" : "Delete"
  return count > 1 ? `${verb} ${count.toLocaleString()} rows` : `${verb} row`
}
