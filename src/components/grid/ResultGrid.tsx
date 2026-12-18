import { useVirtualizer } from "@tanstack/react-virtual"
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react"
import { cellToEditText } from "../../lib/cellEdit"
import { gridCopyText, type GridCopyKind } from "../../lib/gridCopy"
import type { DisplayRow } from "../../lib/gridEdits"
import {
  inScreenOrder,
  moveColumn,
  nearestVisible,
  nextSort,
  positionsOf,
  sortRows,
  visibleColumns,
  type GridLayout,
} from "../../lib/gridView"
import type { Point } from "../../lib/menuPosition"
import type { Cell, ColumnInfo } from "../../lib/mysql"
import {
  clearSelection,
  clickRow,
  copiesWholeRows,
  copyTargetRows,
  EMPTY_ROW_SELECTION,
  isAllSelected,
  selectAll,
  selectedRows,
  selectOnly,
  toggleRow,
  type RowSelection,
} from "../../lib/rowSelection"
import { isMac, matchesShortcut } from "../../lib/shortcuts"
import { CellEditor } from "./CellEditor"
import { copyToClipboard } from "./clipboard"
import { columnListItems, headerMenuItems } from "./columnMenuItems"
import { copyMenuItems } from "./copyMenuItems"
import { GRID_CONTEXT_MENU_CLASS, GridContextMenu } from "./GridContextMenu"
import { GridHeader } from "./GridHeader"
import { GridRow, type GridSelection } from "./GridRow"
import type { MenuItem } from "../ui/Menu"
import {
  CLEAR_SELECTION_SHORTCUT,
  COLUMN_MENU_SHORTCUTS,
  COPY_CELL_SHORTCUT,
  COPY_ROW_SHORTCUT,
  SELECT_ALL_ROWS_SHORTCUT,
} from "./gridShortcuts"
import { MIN_COLUMN_WIDTH, useColumnWidths } from "./useColumnWidths"
import { useGridView } from "./useGridView"
import "./grid.css"

export { COPY_CELL_SHORTCUT, COPY_ROW_SHORTCUT } from "./gridShortcuts"
export type { GridSelection } from "./GridRow"
export type { GridLayout } from "../../lib/gridView"

export const ROW_HEIGHT = 26
const GUTTER_WIDTH = 52
const CHECK_WIDTH = 28
const OVERSCAN = 12
/** Gap between the column button and the column list it opens. */
const MENU_OFFSET = 2

/** Updates the row selection from its latest value, like a state setter's updater form. */
export type RowSelectionUpdate = (update: (current: RowSelection) => RowSelection) => void

/**
 * Props speak in the grid's own coordinates: rows are indexes into `rows` and columns into
 * `columns`, whatever order the user sorted or moved them into on screen.
 */
export interface ResultGridProps {
  columns: readonly ColumnInfo[]
  /** Original rows, used to seed column widths. */
  sourceRows: readonly Cell[][]
  rows: readonly DisplayRow[]
  editable: boolean
  selection: GridSelection | null
  onSelect: (selection: GridSelection) => void
  /** Returns an error message to keep the editor open, or null once the edit is recorded. */
  onCommit?: (row: DisplayRow, col: number, text: string) => string | null
  /**
   * Whether one cell of an editable grid can be edited inline. Without it every cell can.
   * Double-click or Enter on a cell that can't calls `onEditUnavailable` instead.
   */
  canEditCell?: (target: GridSelection) => boolean
  onEditUnavailable?: (target: GridSelection) => void
  /** Tooltip of the cell editor; defaults to the SQL NULL hint. */
  editorHint?: string
  /** Text shown for unset cells of inserted rows, per column (e.g. "default", "auto"). */
  insertPlaceholder?: (col: number) => string
  /**
   * Identity of the grid within its tab (`${tabId}:...`). Resized widths, column order and
   * hidden columns are kept per key and column names, and forgotten when the tab closes.
   */
  widthKey?: string
  /** Identity of the loaded rows; a remounted grid keeps its sort only for the same key. */
  resultKey?: string
  /** Reports the columns and row order on screen whenever they change. */
  onLayoutChange?: (layout: GridLayout) => void
  /**
   * More items for a row's context menu, after the copy items. `rows` are the rows it acts on
   * (the selection, or the right-clicked row), in screen order.
   */
  rowMenuItems?: (rows: readonly number[]) => MenuItem[]
  /**
   * Selected rows. With both this and `onRowSelectionChange` the grid shows row checkboxes and
   * selects rows on click (Mod toggles, Shift extends), Mod+A and Esc.
   */
  rowSelection?: RowSelection
  onRowSelectionChange?: RowSelectionUpdate
}

type MenuState =
  | { kind: "cell"; position: Point; cell: GridSelection }
  | { kind: "header"; position: Point; col: number }
  | { kind: "columns"; position: Point }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/**
 * Virtualized result grid. Memoized, so parents should pass stable callbacks; rows re-render
 * only when their own props change. Header clicks sort the loaded rows, header drags move
 * columns, and the corner button or a header's context menu hides and shows them.
 */
export const ResultGrid = memo(function ResultGrid(props: ResultGridProps) {
  const { columns, sourceRows, rows, editable, selection, onSelect, onCommit } = props
  const scrollRef = useRef<HTMLDivElement>(null)
  const columnsButtonRef = useRef<HTMLButtonElement>(null)
  const { widths: storedWidths, resize } = useColumnWidths(columns, sourceRows, props.widthKey)
  const { view, update: updateView } = useGridView(columns, props.widthKey, props.resultKey)
  const [editing, setEditing] = useState<GridSelection | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const changeRows = props.rowSelection ? props.onRowSelectionChange : undefined
  const rowSelection = changeRows ? (props.rowSelection ?? EMPTY_ROW_SELECTION) : null
  // A right-clicked row is already in view; scrolling would also close its menu straight away.
  const skipScroll = useRef(false)

  // Columns can change without a remount; a column the widths don't know yet gets the minimum.
  const widths = useMemo(
    () => columns.map((_, col) => storedWidths[col] ?? MIN_COLUMN_WIDTH),
    [columns, storedWidths],
  )
  const visible = useMemo(() => visibleColumns(view), [view])
  const colPositions = useMemo(() => positionsOf(visible, columns.length), [visible, columns])
  const rowOrder = useMemo(() => sortRows(rows, view.sort), [rows, view.sort])
  const rowPositions = useMemo(() => positionsOf(rowOrder, rows.length), [rowOrder, rows])

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: OVERSCAN,
  })

  // Read by the selection effect, which follows the focused cell rather than re-sorts.
  const positionsRef = useRef(rowPositions)
  useEffect(() => {
    positionsRef.current = rowPositions
  })
  useEffect(() => {
    if (skipScroll.current) {
      skipScroll.current = false
      return
    }
    const position = selection ? (positionsRef.current[selection.row] ?? -1) : -1
    if (position >= 0) virtualizer.scrollToIndex(position, { align: "auto" })
  }, [selection, virtualizer])

  // A new sort shows its first rows.
  const sortChanged = useRef(view.sort)
  useEffect(() => {
    if (sortChanged.current === view.sort) return
    sortChanged.current = view.sort
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [view.sort])

  // Hiding the focused column moves the focus to the closest column still on screen.
  useEffect(() => {
    if (!selection || !view.hidden.has(selection.col)) return
    const col = nearestVisible(view, selection.col)
    if (col !== null) onSelect({ row: selection.row, col })
  }, [selection, view, onSelect])

  const { onLayoutChange } = props
  const layout = useMemo<GridLayout>(
    () => ({ view, columns: visible, rowOrder }),
    [view, visible, rowOrder],
  )
  useEffect(() => {
    onLayoutChange?.(layout)
  }, [layout, onLayoutChange])

  const checkWidth = rowSelection ? CHECK_WIDTH : 0
  const leadWidth = checkWidth + GUTTER_WIDTH
  const template = `${rowSelection ? `${CHECK_WIDTH}px ` : ""}${GUTTER_WIDTH}px ${visible.map((col) => `${widths[col]}px`).join(" ")}`
  const totalWidth = leadWidth + visible.reduce((sum, col) => sum + widths[col], 0)

  // Rows receive stable callbacks that read the latest props, so GridRow's memo holds.
  const { canEditCell, onEditUnavailable } = props
  const latest = useRef({
    rows,
    rowOrder,
    editable,
    onCommit,
    selection,
    onSelect,
    changeRows,
    canEditCell,
    onEditUnavailable,
  })
  useEffect(() => {
    latest.current = {
      rows,
      rowOrder,
      editable,
      onCommit,
      selection,
      onSelect,
      changeRows,
      canEditCell,
      onEditUnavailable,
    }
  })
  const startEdit = useCallback((target: GridSelection) => {
    const current = latest.current
    const row = current.rows[target.row]
    if (!current.editable || !current.onCommit || !row || row.deleted) return
    if (current.canEditCell && !current.canEditCell(target)) {
      current.onEditUnavailable?.(target)
      return
    }
    setEditing(target)
  }, [])

  const press = useCallback((target: GridSelection, event: MouseEvent) => {
    const mac = isMac()
    // Ctrl+click is a right click on macOS; the context menu handles it.
    if (event.button !== 0 || (mac && event.ctrlKey)) return
    const current = latest.current
    current.onSelect(target)
    const modifiers = { toggle: mac ? event.metaKey : event.ctrlKey, extend: event.shiftKey }
    // Shift extends over the rows between on screen, which a sort reorders.
    current.changeRows?.((rows) => clickRow(rows, target.row, modifiers, current.rowOrder))
  }, [])

  const openMenu = useCallback((target: GridSelection, event: MouseEvent) => {
    event.preventDefault()
    const current = latest.current
    const focused = current.selection
    if (focused?.row !== target.row || focused.col !== target.col) skipScroll.current = true
    current.onSelect(target)
    current.changeRows?.((rows) => (rows.rows.has(target.row) ? rows : selectOnly(target.row)))
    setMenu({ kind: "cell", position: { x: event.clientX, y: event.clientY }, cell: target })
  }, [])

  const openHeaderMenu = useCallback((col: number, event: MouseEvent) => {
    event.preventDefault()
    setMenu({ kind: "header", position: { x: event.clientX, y: event.clientY }, col })
  }, [])

  const toggleColumnsMenu = useCallback(() => {
    const button = columnsButtonRef.current
    if (!button) return
    const rect = button.getBoundingClientRect()
    setMenu((open) =>
      open?.kind === "columns"
        ? null
        : { kind: "columns", position: { x: rect.left, y: rect.bottom + MENU_OFFSET } },
    )
  }, [])

  const closeMenu = useCallback(() => {
    setMenu(null)
    skipScroll.current = false
    const active = document.activeElement
    if (!active || active === document.body || active.closest(`.${GRID_CONTEXT_MENU_CLASS}`)) {
      scrollRef.current?.focus()
    }
  }, [])

  const sortColumn = useCallback((col: number) => updateView((v) => nextSort(v, col)), [updateView])
  const placeColumn = useCallback(
    (col: number, before: number | null) => updateView((v) => moveColumn(v, col, before)),
    [updateView],
  )

  const toggle = useCallback((index: number) => {
    latest.current.changeRows?.((rows) => toggleRow(rows, index))
  }, [])

  // A checkbox would otherwise take focus, and the grid's keys would stop working.
  const keepFocus = useCallback((event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    scrollRef.current?.focus()
  }, [])

  const selectEvery = () => changeRows?.(() => selectAll(rows.length))
  const clearRows = () => changeRows?.(() => clearSelection())

  /**
   * Copies `kind` for the given rows and cell, as shown: rows in screen order, the columns on
   * screen left to right. Returns false when there is nothing to copy.
   */
  const copy = (kind: GridCopyKind, targetRows: readonly number[], cell: GridSelection | null) => {
    const text = gridCopyText(kind, {
      rows,
      columnNames: columns.map((column) => column.name),
      targetRows: inScreenOrder(targetRows, rowPositions),
      cell,
      columns: visible,
    })
    if (text === null) return false
    copyToClipboard(text)
    return true
  }

  /** Moves the focused cell on screen; the row selection follows it, like a spreadsheet's. */
  const move = (dRow: number, dCol: number) => {
    const fromRow = selection ? Math.max(0, rowPositions[selection.row] ?? 0) : 0
    const fromCol = selection ? Math.max(0, colPositions[selection.col] ?? 0) : 0
    const row = rowOrder[clamp(fromRow + dRow, 0, rows.length - 1)]
    const col = visible[clamp(fromCol + dCol, 0, visible.length - 1)]
    if (row === undefined || col === undefined) return
    onSelect({ row, col })
    changeRows?.(() => selectOnly(row))
  }

  /** Handles the copy and row selection shortcuts; returns whether the key was used. */
  const selectionKey = (event: KeyboardEvent<HTMLDivElement>): boolean => {
    const selected = rowSelection ?? EMPTY_ROW_SELECTION
    const targets = copyTargetRows(selected, selection?.row ?? null)
    if (matchesShortcut(event, COPY_ROW_SHORTCUT)) return copy("rows-with-names", targets, null)
    if (matchesShortcut(event, COPY_CELL_SHORTCUT)) {
      return copiesWholeRows(selected, selection?.row ?? null)
        ? copy("rows", targets, null)
        : copy("cell", [], selection)
    }
    if (!rowSelection) return false
    if (matchesShortcut(event, SELECT_ALL_ROWS_SHORTCUT)) {
      selectEvery()
      return true
    }
    if (matchesShortcut(event, CLEAR_SELECTION_SHORTCUT) && rowSelection.rows.size > 0) {
      clearRows()
      return true
    }
    return false
  }

  /** Opens the header menu of the focused column (or the first one) below its header. */
  const openHeaderMenuByKey = () => {
    const col = selection && (colPositions[selection.col] ?? -1) >= 0 ? selection.col : visible[0]
    if (col === undefined) return
    const header = scrollRef.current?.querySelector(`[data-header-position="${colPositions[col]}"]`)
    const rect = header?.getBoundingClientRect()
    if (!rect) return
    setMenu({ kind: "header", position: { x: rect.left, y: rect.bottom }, col })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    if (COLUMN_MENU_SHORTCUTS.some((shortcut) => matchesShortcut(event, shortcut))) {
      event.preventDefault()
      openHeaderMenuByKey()
      return
    }
    // Keys typed into the cell editor keep their default behaviour, copy included.
    if (rows.length === 0) return
    if (selectionKey(event)) {
      event.preventDefault()
      return
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const steps: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      PageUp: [-20, 0],
      PageDown: [20, 0],
    }
    const step = steps[event.code]
    if (step) {
      event.preventDefault()
      move(step[0], step[1])
    } else if ((event.code === "Enter" || event.code === "F2") && selection) {
      event.preventDefault()
      startEdit(selection)
    }
  }

  const finishEdit = () => {
    setEditing(null)
    scrollRef.current?.focus()
  }

  const menuTargets = (target: GridSelection) =>
    rowSelection?.rows.has(target.row) ? selectedRows(rowSelection) : [target.row]

  const menuItems = () => {
    if (!menu) return []
    if (menu.kind === "columns") return columnListItems({ columns, view, onChange: updateView })
    if (menu.kind === "header") {
      return headerMenuItems({ columns, view, onChange: updateView, col: menu.col })
    }
    const cell = menu.cell
    const targets = inScreenOrder(menuTargets(cell), rowPositions)
    return copyMenuItems({
      targetCount: menuTargets(cell).length,
      hasCell: true,
      selection: rowSelection ? { selected: rowSelection.rows.size, total: rows.length } : null,
      onCopy: (kind) => copy(kind, menuTargets(cell), cell),
      onSelectAll: selectEvery,
      onClearSelection: clearRows,
      extraItems: props.rowMenuItems?.(targets),
    })
  }

  const editPosition = editing ? (colPositions[editing.col] ?? -1) : -1

  return (
    <div
      className="grid"
      ref={scrollRef}
      tabIndex={0}
      role="grid"
      aria-rowcount={rows.length}
      aria-colcount={visible.length}
      aria-multiselectable={rowSelection ? true : undefined}
      aria-keyshortcuts="Shift+F10"
      onKeyDown={onKeyDown}
      // The context menu key also fires this on the grid itself; its menu is opened on keydown.
      onContextMenu={(event) => {
        if (event.target === event.currentTarget) event.preventDefault()
      }}
    >
      <div className="grid__inner" style={{ width: totalWidth }}>
        <GridHeader
          columns={columns}
          visible={visible}
          template={template}
          widths={widths}
          onResize={resize}
          leadWidth={leadWidth}
          gutterLeft={checkWidth}
          sort={view.sort}
          onSort={sortColumn}
          onMove={placeColumn}
          onHeaderMenu={openHeaderMenu}
          columnsButtonRef={columnsButtonRef}
          columnsMenuOpen={menu?.kind === "columns"}
          onColumnsMenu={toggleColumnsMenu}
          onCheckboxMouseDown={keepFocus}
          selectAll={
            rowSelection
              ? {
                  checked: isAllSelected(rowSelection, rows.length),
                  indeterminate:
                    rowSelection.rows.size > 0 && !isAllSelected(rowSelection, rows.length),
                  onToggle: () =>
                    isAllSelected(rowSelection, rows.length) ? clearRows() : selectEvery(),
                }
              : undefined
          }
        />
        <div className="grid__body" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((item) => {
            const index = rowOrder[item.index]
            const row = rows[index]
            if (row === undefined) return null
            const editCol = editing?.row === index && editPosition >= 0 ? editing.col : null
            return (
              <div
                key={item.key}
                className="grid__row-slot"
                style={{ transform: `translateY(${item.start}px)` }}
              >
                <GridRow
                  row={row}
                  index={index}
                  position={item.index}
                  columns={visible}
                  template={template}
                  selectedCol={selection?.row === index ? selection.col : null}
                  rowSelected={rowSelection ? rowSelection.rows.has(index) : null}
                  gutterLeft={checkWidth}
                  editable={editable}
                  insertPlaceholder={props.insertPlaceholder}
                  onPress={press}
                  onContextMenu={openMenu}
                  onToggleRow={toggle}
                  onCheckboxMouseDown={keepFocus}
                  onStartEdit={startEdit}
                />
                {editCol !== null && onCommit && (
                  <div
                    className="grid__editor-slot"
                    style={{
                      left:
                        leadWidth +
                        visible.slice(0, editPosition).reduce((sum, col) => sum + widths[col], 0),
                      width: widths[editCol],
                    }}
                  >
                    <CellEditor
                      // Tab moves to the next cell; a fresh editor starts from that cell's value.
                      key={editCol}
                      initial={editInitial(row.cells[editCol])}
                      hint={props.editorHint}
                      onCommit={(text) => {
                        const error = onCommit(row, editCol, text)
                        if (error === null) finishEdit()
                        return error
                      }}
                      onCancel={finishEdit}
                      onTab={(backwards) => {
                        const at = clamp(editPosition + (backwards ? -1 : 1), 0, visible.length - 1)
                        const next = { row: index, col: visible[at] }
                        onSelect(next)
                        // Tab stops on a cell that can't be edited inline instead of opening it.
                        if (canEditCell && !canEditCell(next)) finishEdit()
                        else setEditing(next)
                      }}
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
      {menu && (
        <GridContextMenu
          key={menu.kind}
          position={menu.position}
          onClose={closeMenu}
          label={menu.kind === "cell" ? undefined : "Columns"}
          className={menu.kind === "cell" ? undefined : "grid-columns-menu"}
          triggerRef={menu.kind === "columns" ? columnsButtonRef : undefined}
          // Hiding a column scrolls the grid (and may move the focused cell into view); the
          // column list stays open for the next choice.
          closeOnScroll={menu.kind === "cell"}
          items={menuItems()}
        />
      )}
    </div>
  )
})

function editInitial(cell: Cell | undefined): string {
  return cell ? cellToEditText(cell) : ""
}
