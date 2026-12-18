import type { DisplayRow } from "./gridEdits"
import type { Cell } from "./mysql"

/**
 * How a result grid lays out its columns and rows on screen, independent of the data. Column
 * numbers are indexes into the grid's `columns` (the original order) throughout; the grid maps
 * them to screen positions only when drawing.
 */

export type SortDirection = "asc" | "desc"

export interface GridSort {
  /** Original column index. */
  col: number
  dir: SortDirection
}

export interface GridView {
  /** Every original column index once, left to right; hidden columns keep their place. */
  order: readonly number[]
  hidden: ReadonlySet<number>
  sort: GridSort | null
}

/** What a grid shows, for the toolbar copy and the export menus of its parent. */
export interface GridLayout {
  view: GridView
  /** Original column indexes on screen, left to right. */
  columns: readonly number[]
  /** Indexes into the grid's `rows`, in screen order. */
  rowOrder: readonly number[]
}

const range = (count: number) => Array.from({ length: Math.max(0, count) }, (_, i) => i)

export function defaultView(count: number): GridView {
  return { order: range(count), hidden: new Set(), sort: null }
}

function isIdentity(order: readonly number[]): boolean {
  return order.every((col, index) => col === index)
}

/** Whether the columns differ from the result: moved or hidden. Sorting doesn't count. */
export function hasColumnChanges(view: GridView): boolean {
  return view.hidden.size > 0 || !isIdentity(view.order)
}

export function isDefaultView(view: GridView): boolean {
  return view.sort === null && !hasColumnChanges(view)
}

/** Original column indexes on screen, left to right. */
export function visibleColumns(view: GridView): number[] {
  return view.order.filter((col) => !view.hidden.has(col))
}

/** Screen position of every original index of `order` (`order` maps position → original). */
export function positionsOf(order: readonly number[], count: number): number[] {
  const positions = new Array<number>(count).fill(-1)
  order.forEach((original, position) => {
    if (original >= 0 && original < count) positions[original] = position
  })
  return positions
}

/**
 * `indexes` sorted by their screen position. Indexes without one (rows added since the
 * positions were taken) follow in their own order.
 */
export function inScreenOrder(indexes: Iterable<number>, positions: readonly number[]): number[] {
  const at = (index: number) => {
    const position = positions[index] ?? -1
    return position >= 0 ? position : Number.MAX_SAFE_INTEGER
  }
  return [...indexes].sort((a, b) => at(a) - at(b) || a - b)
}

/** A header click: ascending, then descending, then unsorted. Another column starts over. */
export function nextSort(view: GridView, col: number): GridView {
  const current = view.sort?.col === col ? view.sort.dir : null
  const dir: SortDirection | null = current === null ? "asc" : current === "asc" ? "desc" : null
  return sortBy(view, col, dir)
}

export function sortBy(view: GridView, col: number, dir: SortDirection | null): GridView {
  return { ...view, sort: dir === null ? null : { col, dir } }
}

/** Whether `col` is the only column left on screen, which can't be hidden. */
export function isLastVisible(view: GridView, col: number): boolean {
  const visible = visibleColumns(view)
  return visible.length === 1 && visible[0] === col
}

/** Hides or shows one column. The last column on screen stays. */
export function setColumnHidden(view: GridView, col: number, hidden: boolean): GridView {
  if (!view.order.includes(col) || view.hidden.has(col) === hidden) return view
  if (hidden && isLastVisible(view, col)) return view
  const next = new Set(view.hidden)
  if (hidden) next.add(col)
  else next.delete(col)
  return { ...view, hidden: next }
}

/**
 * The column on screen closest to `col` in the view's order: itself when shown, else the next
 * shown one to its right, else to its left. Null when nothing is shown.
 */
export function nearestVisible(view: GridView, col: number): number | null {
  if (view.order.includes(col) && !view.hidden.has(col)) return col
  const at = view.order.indexOf(col)
  const shown = (c: number) => !view.hidden.has(c)
  const right = at < 0 ? undefined : view.order.slice(at + 1).find(shown)
  const left = at < 0 ? undefined : view.order.slice(0, at).reverse().find(shown)
  return right ?? left ?? visibleColumns(view)[0] ?? null
}

export function showAllColumns(view: GridView): GridView {
  return view.hidden.size === 0 ? view : { ...view, hidden: new Set() }
}

/**
 * Moves `col` in front of `before` (both original indexes), or to the end when `before` is
 * null. Hidden columns keep their place among the others.
 */
export function moveColumn(view: GridView, col: number, before: number | null): GridView {
  if (col === before || !view.order.includes(col)) return view
  const rest = view.order.filter((c) => c !== col)
  const at = before === null ? -1 : rest.indexOf(before)
  const order = at < 0 ? [...rest, col] : [...rest.slice(0, at), col, ...rest.slice(at)]
  return order.every((c, i) => c === view.order[i]) ? view : { ...view, order }
}

/**
 * Where a column dropped at screen position `drop` (0 = before the first visible column,
 * `visible.length` = after the last) goes: in front of the visible column there, or at the end.
 */
export function dropTarget(visible: readonly number[], drop: number): number | null {
  return drop >= 0 && drop < visible.length ? visible[drop] : null
}

/** Name of each column made unique by its occurrence: `id`, `id` become `id#0`, `id#1`. */
function columnKeys(names: readonly string[]): string[] {
  const seen = new Map<string, number>()
  return names.map((name) => {
    const n = seen.get(name) ?? 0
    seen.set(name, n + 1)
    return `${name}#${n}`
  })
}

/**
 * Carries a view over to a new column list, matching columns by name (repeated names by their
 * occurrence). Columns that are gone drop out; new ones show at the end. A view that never moved
 * a column keeps following the result's order.
 */
export function reconcileView(
  view: GridView,
  oldNames: readonly string[],
  newNames: readonly string[],
): GridView {
  const oldKeys = columnKeys(oldNames)
  const newKeys = columnKeys(newNames)
  const indexOf = new Map(newKeys.map((key, index) => [key, index]))
  const mapCol = (col: number): number | undefined => {
    const key = oldKeys[col]
    return key === undefined ? undefined : indexOf.get(key)
  }
  const kept = view.order.map(mapCol).filter((col): col is number => col !== undefined)
  const keptSet = new Set(kept)
  const order = isIdentity(view.order)
    ? range(newNames.length)
    : [...kept, ...range(newNames.length).filter((col) => !keptSet.has(col))]
  const hidden = new Set(
    [...view.hidden].map(mapCol).filter((col): col is number => col !== undefined),
  )
  const sortCol = view.sort ? mapCol(view.sort.col) : undefined
  const sort = view.sort && sortCol !== undefined ? { col: sortCol, dir: view.sort.dir } : null
  const next: GridView = { order, hidden, sort }
  // Hiding every remaining column would leave an empty grid.
  return visibleColumns(next).length === 0 && order.length > 0 ? showAllColumns(next) : next
}

/** Sort key of a cell; null for NULL and missing values, which sort last either way. */
type SortKey =
  { rank: 0; num: DecimalKey } | { rank: 1; bool: boolean } | { rank: 2; text: string } | null

/** A finite number as sign, significant digits and point position: 0.digits × 10^point. */
export interface DecimalKey {
  sign: -1 | 0 | 1
  digits: string
  point: number
  infinite?: boolean
}

const NUMBER_TEXT = /^\s*([+-])?(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?\s*$/

/** Parses decimal text exactly, without going through a float. Null when it isn't a number. */
export function parseDecimal(text: string): DecimalKey | null {
  const match = NUMBER_TEXT.exec(text)
  if (!match) return null
  const [, signText, whole = "", fraction = "", exponent = "0"] = match
  if (whole.length + fraction.length === 0) return null
  let digits = whole + fraction
  let point = whole.length + Number(exponent)
  const leading = digits.length - digits.replace(/^0+/, "").length
  digits = digits.slice(leading).replace(/0+$/, "")
  point -= leading
  if (digits.length === 0) return { sign: 0, digits: "", point: 0 }
  return { sign: signText === "-" ? -1 : 1, digits, point }
}

function floatKey(value: number): DecimalKey | null {
  if (Number.isNaN(value)) return null
  if (!Number.isFinite(value))
    return { sign: value > 0 ? 1 : -1, digits: "", point: 0, infinite: true }
  return parseDecimal(String(value))
}

function compareMagnitude(a: DecimalKey, b: DecimalKey): number {
  if (a.infinite || b.infinite) return Number(Boolean(a.infinite)) - Number(Boolean(b.infinite))
  if (a.point !== b.point) return a.point - b.point
  // Same point: the digit strings compare like the numbers (no trailing zeros on either).
  return a.digits < b.digits ? -1 : a.digits > b.digits ? 1 : 0
}

export function compareDecimals(a: DecimalKey, b: DecimalKey): number {
  if (a.sign !== b.sign) return a.sign - b.sign
  if (a.sign === 0) return 0
  return a.sign * compareMagnitude(a, b)
}

const collator = new Intl.Collator(undefined, { numeric: true })

function sortKey(cell: Cell | undefined): SortKey {
  if (!cell) return null
  switch (cell.t) {
    case "null":
      return null
    case "float": {
      const num = floatKey(cell.v)
      return num ? { rank: 0, num } : null
    }
    case "int":
    case "decimal": {
      const num = parseDecimal(cell.v)
      return num ? { rank: 0, num } : { rank: 2, text: cell.v }
    }
    case "bool":
      return { rank: 1, bool: cell.v }
    default:
      return { rank: 2, text: cell.v }
  }
}

/** Orders two non-null keys: numbers, then booleans, then text. */
function compareKeys(a: NonNullable<SortKey>, b: NonNullable<SortKey>): number {
  if (a.rank !== b.rank) return a.rank - b.rank
  if (a.rank === 0 && b.rank === 0) return compareDecimals(a.num, b.num)
  if (a.rank === 1 && b.rank === 1) return Number(a.bool) - Number(b.bool)
  if (a.rank === 2 && b.rank === 2) return collator.compare(a.text, b.text)
  return 0
}

/**
 * Ascending order of two cells. Numbers (int, decimal, float) compare exactly by value, text
 * naturally ("a2" before "a10"); NULL and missing cells come after everything else.
 */
export function compareCells(a: Cell | undefined, b: Cell | undefined): number {
  const ka = sortKey(a)
  const kb = sortKey(b)
  if (ka === null || kb === null) return Number(ka === null) - Number(kb === null)
  return compareKeys(ka, kb)
}

/**
 * Screen order of `rows` (indexes into it). Without a sort that is their own order. With one,
 * loaded rows are sorted stably by the column, NULL and missing values last in either
 * direction, and rows still to be inserted stay at the bottom in the order they were added.
 */
export function sortRows(rows: readonly DisplayRow[], sort: GridSort | null): number[] {
  if (!sort) return range(rows.length)
  const loaded: { index: number; key: SortKey }[] = []
  const inserted: number[] = []
  rows.forEach((row, index) => {
    if (row.ref.kind === "insert") inserted.push(index)
    else loaded.push({ index, key: sortKey(row.cells[sort.col]) })
  })
  const direction = sort.dir === "asc" ? 1 : -1
  loaded.sort((a, b) => {
    if (a.key === null || b.key === null) {
      const nulls = Number(a.key === null) - Number(b.key === null)
      return nulls || a.index - b.index
    }
    return direction * compareKeys(a.key, b.key) || a.index - b.index
  })
  return [...loaded.map((entry) => entry.index), ...inserted]
}
