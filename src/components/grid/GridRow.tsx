import { memo, type MouseEvent } from "react"
import { cellTone, formatCell } from "../../lib/cellFormat"
import type { DisplayRow } from "../../lib/gridEdits"

/** A cell by its row in the grid's `rows` and its column in `columns` (original indexes). */
export interface GridSelection {
  row: number
  col: number
}

export interface GridRowProps {
  row: DisplayRow
  /** Index of the row in the grid's `rows`; targets carry it. */
  index: number
  /** Screen position of the row (0 at the top), shown as its number. */
  position: number
  /** Original column indexes on screen, left to right. */
  columns: readonly number[]
  template: string
  /** Original index of the focused column when this row holds the focused cell. */
  selectedCol: number | null
  /** Whether the row is in the row selection; null when the grid doesn't select rows. */
  rowSelected: boolean | null
  /** Left offset of the sticky row number (the check column's width). */
  gutterLeft: number
  editable: boolean
  insertPlaceholder?: (col: number) => string
  /** A press on a cell or the row number. */
  onPress: (target: GridSelection, event: MouseEvent) => void
  onContextMenu: (target: GridSelection, event: MouseEvent) => void
  onToggleRow: (index: number) => void
  /** Keeps keyboard focus on the grid when a checkbox is pressed. */
  onCheckboxMouseDown: (event: MouseEvent) => void
  onStartEdit: (selection: GridSelection) => void
}

export const GridRow = memo(function GridRow(props: GridRowProps) {
  const { row, index, columns, template, selectedCol, rowSelected, onPress, onContextMenu } = props
  const inserted = row.ref.kind === "insert"
  // The row number keeps the focused column, or takes the first one on screen.
  const gutterCol =
    selectedCol !== null && columns.includes(selectedCol) ? selectedCol : (columns[0] ?? 0)
  const gutterTarget = { row: index, col: gutterCol }
  return (
    <div
      className="grid__row"
      role="row"
      aria-selected={rowSelected ?? undefined}
      data-deleted={row.deleted || undefined}
      data-inserted={inserted || undefined}
      data-selected={selectedCol !== null || undefined}
      data-row-selected={rowSelected || undefined}
      style={{ gridTemplateColumns: template }}
    >
      {rowSelected !== null && (
        <span className="grid__check" role="gridcell">
          <label className="grid__check-hit" onMouseDown={props.onCheckboxMouseDown}>
            <input
              type="checkbox"
              tabIndex={-1}
              aria-label={`Select row ${props.position + 1}`}
              checked={rowSelected}
              onChange={() => props.onToggleRow(index)}
            />
          </label>
        </span>
      )}
      <span
        className="grid__gutter"
        style={{ left: props.gutterLeft }}
        onMouseDown={(event) => onPress(gutterTarget, event)}
        onContextMenu={(event) => onContextMenu(gutterTarget, event)}
      >
        {inserted ? "+" : props.position + 1}
      </span>
      {columns.map((col) => {
        const cell = row.cells[col]
        return (
          <span
            key={col}
            role="gridcell"
            className="grid__td"
            data-tone={cell ? cellTone(cell) : "placeholder"}
            data-changed={row.changed[col] || undefined}
            data-selected={selectedCol === col || undefined}
            data-editable={props.editable || undefined}
            onMouseDown={(event) => onPress({ row: index, col }, event)}
            onContextMenu={(event) => onContextMenu({ row: index, col }, event)}
            onDoubleClick={() => props.onStartEdit({ row: index, col })}
          >
            {cell ? formatCell(cell) : (props.insertPlaceholder?.(col) ?? "default")}
          </span>
        )
      })}
    </div>
  )
})
