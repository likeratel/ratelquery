import { ArrowDown, ArrowUp, Columns3 } from "lucide-react"
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react"
import { dropTarget, type GridSort } from "../../lib/gridView"
import type { ColumnInfo } from "../../lib/mysql"
import { isMac } from "../../lib/shortcuts"

export interface HeaderSelectAll {
  checked: boolean
  indeterminate: boolean
  onToggle: () => void
}

/** Pointer travel that turns a header press into a drag instead of a sort click. */
const DRAG_THRESHOLD = 4
/** Distance from the grid's edge at which dragging a header scrolls the grid sideways. */
const EDGE_SCROLL_ZONE = 32
/** Pixels scrolled per animation frame while a dragged header is held near an edge. */
const EDGE_SCROLL_STEP = 12

interface GridHeaderProps {
  columns: readonly ColumnInfo[]
  /** Original column indexes on screen, left to right. */
  visible: readonly number[]
  template: string
  /** Widths of every column, by original index. */
  widths: readonly number[]
  onResize: (col: number, width: number) => void
  /** Width of the check and row number columns before the first data column. */
  leadWidth: number
  /** Left offset of the sticky row number corner (the check column's width). */
  gutterLeft: number
  sort: GridSort | null
  /** A click on a header: the next sort of that column. */
  onSort: (col: number) => void
  /** A header dragged in front of `before`, or to the end when it is null. */
  onMove: (col: number, before: number | null) => void
  onHeaderMenu: (col: number, event: MouseEvent) => void
  /** The corner button that opens the column list. */
  columnsButtonRef: RefObject<HTMLButtonElement | null>
  columnsMenuOpen: boolean
  onColumnsMenu: () => void
  /** The select-all checkbox, when the grid selects rows. */
  selectAll?: HeaderSelectAll
  /** Keeps keyboard focus on the grid when a checkbox is pressed. */
  onCheckboxMouseDown: (event: MouseEvent) => void
}

interface DragState {
  col: number
  /** Screen position the column would land at, 0 to `visible.length`. */
  drop: number
}

/** Screen position a header dropped at `x` lands at: before the first header past its middle. */
function dropPositionAt(header: Element, x: number): number {
  const cells = [...header.querySelectorAll<HTMLElement>("[data-header-position]")]
  const index = cells.findIndex((cell) => {
    const rect = cell.getBoundingClientRect()
    return x < rect.left + rect.width / 2
  })
  return index < 0 ? cells.length : index
}

/** Scrolls the grid sideways when `x` is near its edge; returns whether it moved. */
function scrollNearEdge(scroller: Element | null, x: number, leadWidth: number): boolean {
  if (!scroller) return false
  const rect = scroller.getBoundingClientRect()
  const before = scroller.scrollLeft
  if (x < rect.left + leadWidth + EDGE_SCROLL_ZONE) scroller.scrollLeft -= EDGE_SCROLL_STEP
  else if (x > rect.right - EDGE_SCROLL_ZONE) scroller.scrollLeft += EDGE_SCROLL_STEP
  return scroller.scrollLeft !== before
}

function ariaSort(sort: GridSort | null, col: number) {
  if (sort?.col !== col) return undefined
  return sort.dir === "asc" ? "ascending" : "descending"
}

export function GridHeader(props: GridHeaderProps) {
  const { columns, visible, template, widths, onResize, selectAll, sort } = props
  const [drag, setDrag] = useState<DragState | null>(null)
  // Cancels the header press in progress, if any; also run when the grid goes away mid-drag.
  const cancelPress = useRef<(() => void) | null>(null)
  useEffect(() => () => cancelPress.current?.(), [])

  const startResize = (col: number) => (event: PointerEvent<HTMLSpanElement>) => {
    event.preventDefault()
    // The header under the handle would otherwise take the press as a sort click or a drag.
    event.stopPropagation()
    const handle = event.currentTarget
    const startX = event.clientX
    const startWidth = widths[col]
    handle.setPointerCapture(event.pointerId)
    const onMove = (move: globalThis.PointerEvent) =>
      onResize(col, startWidth + move.clientX - startX)
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove)
      handle.removeEventListener("pointerup", onUp)
      handle.removeEventListener("pointercancel", onUp)
    }
    handle.addEventListener("pointermove", onMove)
    handle.addEventListener("pointerup", onUp)
    handle.addEventListener("pointercancel", onUp)
  }

  /**
   * A press that stays put sorts the column; one that travels drags it to a new place. Esc, a
   * cancelled pointer or a lost pointer capture drops the drag without moving anything.
   */
  const startPress = (col: number) => (event: PointerEvent<HTMLSpanElement>) => {
    // Ctrl+click is a right click on macOS; the context menu handles it.
    if (event.button !== 0 || (isMac() && event.ctrlKey)) return
    cancelPress.current?.()
    const cell = event.currentTarget
    const header = cell.parentElement
    if (!header) return
    const scroller = header.closest(".grid")
    const pointerId = event.pointerId
    const startX = event.clientX
    let x = startX
    let dragging = false
    let drop = -1
    let frame = 0
    let done = false
    const place = () => {
      drop = dropPositionAt(header, x)
      setDrag({ col, drop })
    }
    // Keeps scrolling while the pointer rests near an edge, not only when it moves.
    const scrollFrame = () => {
      if (scrollNearEdge(scroller, x, props.leadWidth)) place()
      frame = requestAnimationFrame(scrollFrame)
    }
    const onPointerMove = (move: globalThis.PointerEvent) => {
      x = move.clientX
      if (!dragging && Math.abs(x - startX) < DRAG_THRESHOLD) return
      if (!dragging) {
        dragging = true
        frame = requestAnimationFrame(scrollFrame)
      }
      place()
    }
    const onKeyDown = (key: KeyboardEvent) => {
      if (key.code !== "Escape") return
      // The grid would otherwise also clear its row selection.
      key.preventDefault()
      key.stopPropagation()
      finish(false)
    }
    const onUp = () => finish(true)
    const onCancel = () => finish(false)
    const finish = (completed: boolean) => {
      if (done) return
      done = true
      cancelAnimationFrame(frame)
      cell.removeEventListener("pointermove", onPointerMove)
      cell.removeEventListener("pointerup", onUp)
      cell.removeEventListener("pointercancel", onCancel)
      cell.removeEventListener("lostpointercapture", onCancel)
      window.removeEventListener("keydown", onKeyDown, true)
      if (cell.hasPointerCapture(pointerId)) cell.releasePointerCapture(pointerId)
      cancelPress.current = null
      setDrag(null)
      if (!completed) return
      if (!dragging) {
        props.onSort(col)
        return
      }
      const from = visible.indexOf(col)
      // Dropping right before or after itself leaves the column where it is on screen.
      if (drop >= 0 && drop !== from && drop !== from + 1) {
        props.onMove(col, dropTarget(visible, drop))
      }
    }
    cell.setPointerCapture(pointerId)
    cell.addEventListener("pointermove", onPointerMove)
    cell.addEventListener("pointerup", onUp)
    cell.addEventListener("pointercancel", onCancel)
    cell.addEventListener("lostpointercapture", onCancel)
    window.addEventListener("keydown", onKeyDown, true)
    cancelPress.current = onCancel
  }

  const from = drag ? visible.indexOf(drag.col) : -1
  // Dropping right before or after itself leaves the column where it is.
  const dropLeft =
    drag && drag.drop !== from && drag.drop !== from + 1
      ? props.leadWidth + visible.slice(0, drag.drop).reduce((sum, col) => sum + widths[col], 0)
      : null

  return (
    <div className="grid__header" role="row" style={{ gridTemplateColumns: template }}>
      {selectAll && (
        <SelectAllCheckbox selectAll={selectAll} onMouseDown={props.onCheckboxMouseDown} />
      )}
      <span className="grid__corner" style={{ left: props.gutterLeft }}>
        <button
          ref={props.columnsButtonRef}
          type="button"
          className="grid__columns-button"
          aria-label="Columns"
          aria-haspopup="menu"
          aria-expanded={props.columnsMenuOpen}
          title="Show, hide or reset columns"
          // Keeps keyboard focus on the grid, like the row checkboxes.
          onMouseDown={(event) => event.preventDefault()}
          onClick={props.onColumnsMenu}
        >
          <Columns3 size={13} strokeWidth={2} />
        </button>
      </span>
      {visible.map((col, position) => {
        const column = columns[col]
        const sorted = sort?.col === col ? sort.dir : null
        return (
          <span
            key={col}
            className="grid__th"
            role="columnheader"
            aria-sort={ariaSort(sort, col)}
            data-header-position={position}
            data-dragging={drag?.col === col || undefined}
            title={`${column.name} · ${column.typeName}${column.nullable ? "" : " · not null"}\nClick to sort, drag to move, right-click for more`}
            onPointerDown={startPress(col)}
            onContextMenu={(event) => props.onHeaderMenu(col, event)}
          >
            <span className="grid__th-title">
              <span className="grid__th-name">{column.name}</span>
              {sorted && (
                <span className="grid__th-sort" aria-hidden="true">
                  {sorted === "asc" ? (
                    <ArrowUp size={11} strokeWidth={2.4} />
                  ) : (
                    <ArrowDown size={11} strokeWidth={2.4} />
                  )}
                </span>
              )}
            </span>
            <span className="grid__th-type">{column.typeName.toLowerCase()}</span>
            <span
              className="grid__resize"
              role="separator"
              aria-orientation="vertical"
              aria-label={`Resize ${column.name}`}
              onPointerDown={startResize(col)}
            />
          </span>
        )
      })}
      {dropLeft !== null && (
        <span className="grid__drop" style={{ left: dropLeft }} aria-hidden="true" />
      )}
    </div>
  )
}

function SelectAllCheckbox({
  selectAll,
  onMouseDown,
}: {
  selectAll: HeaderSelectAll
  onMouseDown: (event: MouseEvent) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = selectAll.indeterminate
  }, [selectAll.indeterminate])
  return (
    <span className="grid__check grid__check--header" role="columnheader">
      <label className="grid__check-hit" onMouseDown={onMouseDown}>
        <input
          ref={ref}
          type="checkbox"
          tabIndex={-1}
          aria-label={selectAll.checked ? "Clear row selection" : "Select all rows"}
          checked={selectAll.checked}
          onChange={selectAll.onToggle}
        />
      </label>
    </span>
  )
}
