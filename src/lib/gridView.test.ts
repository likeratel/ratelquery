import { describe, expect, it } from "vitest"
import type { DisplayRow } from "./gridEdits"
import {
  compareCells,
  defaultView,
  dropTarget,
  hasColumnChanges,
  inScreenOrder,
  isDefaultView,
  moveColumn,
  nearestVisible,
  nextSort,
  parseDecimal,
  positionsOf,
  reconcileView,
  setColumnHidden,
  showAllColumns,
  sortRows,
  visibleColumns,
  type GridView,
} from "./gridView"
import type { Cell } from "./mysql"

const int = (v: string): Cell => ({ t: "int", v })
const dec = (v: string): Cell => ({ t: "decimal", v })
const str = (v: string): Cell => ({ t: "str", v })
const NULL: Cell = { t: "null" }

function loaded(cells: (Cell | undefined)[][]): DisplayRow[] {
  return cells.map((row, index) => ({
    ref: { kind: "existing", index },
    cells: row,
    changed: row.map(() => false),
    deleted: false,
  }))
}

function inserted(id: string, cells: (Cell | undefined)[]): DisplayRow {
  return { ref: { kind: "insert", id }, cells, changed: cells.map(() => true), deleted: false }
}

const view = (order: number[], hidden: number[] = []): GridView => ({
  order,
  hidden: new Set(hidden),
  sort: null,
})

describe("column view", () => {
  it("starts with every column in result order, unsorted", () => {
    const start = defaultView(3)
    expect(visibleColumns(start)).toEqual([0, 1, 2])
    expect(isDefaultView(start)).toBe(true)
    expect(hasColumnChanges(start)).toBe(false)
  })

  it("cycles a column's sort through ascending, descending and off", () => {
    const asc = nextSort(defaultView(2), 1)
    expect(asc.sort).toEqual({ col: 1, dir: "asc" })
    expect(nextSort(asc, 1).sort).toEqual({ col: 1, dir: "desc" })
    expect(nextSort(nextSort(asc, 1), 1).sort).toBeNull()
    expect(nextSort(asc, 0).sort).toEqual({ col: 0, dir: "asc" })
    expect(hasColumnChanges(asc)).toBe(false)
    expect(isDefaultView(asc)).toBe(false)
  })

  it("hides and shows columns but keeps the last one on screen", () => {
    const hidden = setColumnHidden(defaultView(2), 0, true)
    expect(visibleColumns(hidden)).toEqual([1])
    expect(setColumnHidden(hidden, 1, true)).toBe(hidden)
    expect(visibleColumns(setColumnHidden(hidden, 0, false))).toEqual([0, 1])
    expect(visibleColumns(showAllColumns(hidden))).toEqual([0, 1])
    expect(hasColumnChanges(hidden)).toBe(true)
  })

  it("moves a column in front of another or to the end, hidden ones keeping their place", () => {
    const start = view([0, 1, 2, 3], [1])
    expect(moveColumn(start, 3, 0).order).toEqual([3, 0, 1, 2])
    expect(moveColumn(start, 0, null).order).toEqual([1, 2, 3, 0])
    expect(moveColumn(start, 0, 2).order).toEqual([1, 0, 2, 3])
    expect(moveColumn(start, 0, 0)).toBe(start)
    expect(moveColumn(start, 0, 1)).toBe(start)
  })

  it("turns a drop position into the column to land in front of", () => {
    expect(dropTarget([2, 0, 1], 0)).toBe(2)
    expect(dropTarget([2, 0, 1], 2)).toBe(1)
    expect(dropTarget([2, 0, 1], 3)).toBeNull()
  })

  it("finds the closest column on screen for a hidden one", () => {
    const hidden = view([0, 1, 2, 3], [1, 2])
    expect(nearestVisible(hidden, 1)).toBe(3)
    expect(nearestVisible(view([0, 1, 2], [1, 2]), 2)).toBe(0)
    expect(nearestVisible(hidden, 0)).toBe(0)
  })

  it("maps between original indexes and screen positions", () => {
    const positions = positionsOf([2, 0], 3)
    expect(positions).toEqual([1, -1, 0])
    expect(inScreenOrder([0, 1, 2], positions)).toEqual([2, 0, 1])
    expect(inScreenOrder(new Set([0, 2]), positionsOf([2, 1, 0], 3))).toEqual([2, 0])
  })
})

describe("reconcileView", () => {
  it("follows the new columns when the user never moved any", () => {
    const next = reconcileView(view([0, 1], [1]), ["a", "b"], ["c", "a", "b"])
    expect(next.order).toEqual([0, 1, 2])
    expect([...next.hidden]).toEqual([2])
  })

  it("keeps a custom order by name, drops gone columns and adds new ones at the end", () => {
    const start: GridView = { ...view([2, 0, 1]), sort: { col: 0, dir: "desc" } }
    const next = reconcileView(start, ["a", "b", "c"], ["b", "c", "d", "a"])
    expect(next.order).toEqual([1, 3, 0, 2])
    expect(next.sort).toEqual({ col: 3, dir: "desc" })
    expect(reconcileView(start, ["a", "b", "c"], ["b", "c"]).sort).toBeNull()
  })

  it("tells repeated names apart by occurrence", () => {
    const next = reconcileView(view([1, 0, 2], [0]), ["id", "id", "x"], ["x", "id", "id"])
    expect(next.order).toEqual([2, 1, 0])
    expect([...next.hidden]).toEqual([1])
  })

  it("shows every column again rather than none", () => {
    const next = reconcileView(view([1, 0], [0]), ["a", "b"], ["a"])
    expect(visibleColumns(next)).toEqual([0])
  })
})

describe("compareCells", () => {
  it("compares integers and decimals exactly, beyond float precision", () => {
    expect(compareCells(int("99999999999999999999"), int("100000000000000000000"))).toBeLessThan(0)
    expect(compareCells(int("9007199254740993"), int("9007199254740992"))).toBeGreaterThan(0)
    expect(compareCells(dec("1.50"), dec("1.5"))).toBe(0)
    expect(compareCells(dec("-0.001"), dec("0"))).toBeLessThan(0)
    expect(compareCells(dec("-10"), dec("-9.99"))).toBeLessThan(0)
    expect(compareCells(dec("0.12345678901234567891"), dec("0.1234567890123456789"))).toBe(1)
    expect(compareCells({ t: "float", v: 1.25 }, dec("1.3"))).toBeLessThan(0)
    expect(compareCells({ t: "float", v: 1e21 }, int("999999999999999999999"))).toBeGreaterThan(0)
  })

  it("parses decimal text with signs, fractions and exponents", () => {
    expect(parseDecimal("007.50")).toEqual({ sign: 1, digits: "75", point: 1 })
    expect(parseDecimal("-1.5e-3")).toEqual({ sign: -1, digits: "15", point: -2 })
    expect(parseDecimal("0.000")).toEqual({ sign: 0, digits: "", point: 0 })
    expect(parseDecimal("1e")).toBeNull()
    expect(parseDecimal("abc")).toBeNull()
    expect(parseDecimal(".")).toBeNull()
  })

  it("compares text naturally and puts numbers, booleans and text in that order", () => {
    expect(compareCells(str("item2"), str("item10"))).toBeLessThan(0)
    expect(compareCells({ t: "bool", v: false }, { t: "bool", v: true })).toBeLessThan(0)
    expect(compareCells(int("5"), str("1"))).toBeLessThan(0)
    expect(compareCells({ t: "bool", v: true }, str("a"))).toBeLessThan(0)
    expect(compareCells(dec("not a number"), str("a"))).toBeGreaterThan(0)
  })

  it("puts NULL and missing values after everything", () => {
    expect(compareCells(NULL, int("1"))).toBe(1)
    expect(compareCells(undefined, str(""))).toBe(1)
    expect(compareCells(NULL, undefined)).toBe(0)
  })
})

describe("sortRows", () => {
  const rows = loaded([[int("3")], [NULL], [int("1")], [undefined], [int("3")], [int("2")]])

  it("keeps the rows' own order without a sort", () => {
    expect(sortRows(rows, null)).toEqual([0, 1, 2, 3, 4, 5])
  })

  it("sorts stably and keeps NULL and missing values last in either direction", () => {
    expect(sortRows(rows, { col: 0, dir: "asc" })).toEqual([2, 5, 0, 4, 1, 3])
    expect(sortRows(rows, { col: 0, dir: "desc" })).toEqual([0, 4, 5, 2, 1, 3])
  })

  it("leaves rows to be inserted at the bottom in the order they were added", () => {
    const withInserts = [...loaded([[int("2")], [int("1")]]), inserted("a", [int("0")])]
    const more = [...withInserts, inserted("b", [undefined])]
    expect(sortRows(more, { col: 0, dir: "asc" })).toEqual([1, 0, 2, 3])
    expect(sortRows(more, { col: 0, dir: "desc" })).toEqual([0, 1, 2, 3])
  })
})
