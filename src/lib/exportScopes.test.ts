import { describe, expect, it } from "vitest"
import {
  exportViewOf,
  itemExportLayout,
  itemExportScopes,
  loadedRowOrder,
  resultExportColumns,
  rowExportScopes,
} from "./exportScopes"
import type { DisplayRow } from "./gridEdits"
import type { GridLayout } from "./gridView"

describe("rowExportScopes", () => {
  it("offers the full result for single statement runs", () => {
    const [visible, full] = rowExportScopes(1234, true)
    expect(visible).toMatchObject({ id: "visible", hint: `${(1234).toLocaleString()} loaded` })
    expect(full).toMatchObject({ id: "full", disabled: false, title: undefined })
  })

  it("explains why the full result is off for multi-statement runs", () => {
    const [, full] = rowExportScopes(3, false)
    expect(full).toMatchObject({ disabled: true, hint: "Single statement only" })
    expect(full.title).toMatch(/single statement/)
  })
})

describe("itemExportScopes", () => {
  it("names the request kind", () => {
    expect(itemExportScopes({ scan: { table: "t" } })[0].hint).toMatch(/^Scans/)
    expect(itemExportScopes({ query: { table: "t", hash: { S: "a" } } })[0].hint).toMatch(
      /^Queries/,
    )
  })
})

const layout = (overrides: Partial<GridLayout["view"]> = {}, rowOrder = [0, 1, 2]): GridLayout => {
  const view = { order: [0, 1, 2], hidden: new Set<number>(), sort: null, ...overrides }
  return { view, columns: view.order.filter((col) => !view.hidden.has(col)), rowOrder }
}

describe("export as shown", () => {
  it("tells what the grid changes: columns and sort", () => {
    expect(exportViewOf(null)).toEqual({
      sorted: false,
      columnsChanged: false,
      hiddenColumns: false,
    })
    expect(exportViewOf(layout({ sort: { col: 0, dir: "asc" } }))).toEqual({
      sorted: true,
      columnsChanged: false,
      hiddenColumns: false,
    })
    expect(exportViewOf(layout({ order: [1, 0, 2] }))).toMatchObject({
      columnsChanged: true,
      hiddenColumns: false,
    })
    expect(exportViewOf(layout({ hidden: new Set([2]) }))).toMatchObject({
      columnsChanged: true,
      hiddenColumns: true,
    })
  })

  it("says the full result keeps the shown columns but not the sort", () => {
    const view = { sorted: true, columnsChanged: true, hiddenColumns: true }
    const [visible, full] = rowExportScopes(3, true, view)
    expect(visible.hint).toBe("3 loaded · as shown")
    expect(full.hint).toBe("Re-runs without the row limit · shown columns · sort not applied")
    expect(rowExportScopes(3, false, view)[1].hint).toBe("Single statement only")
  })

  it("says the item export leaves hidden columns out, puts moved ones first, and drops the sort", () => {
    const scan = { scan: { table: "t" } }
    const hint = (view: { sorted: boolean; columnsChanged: boolean; hiddenColumns: boolean }) =>
      itemExportScopes(scan, view)[0].hint
    expect(hint({ sorted: true, columnsChanged: true, hiddenColumns: true })).toBe(
      "Scans every page, not just this one · hidden columns left out · sort not applied",
    )
    expect(hint({ sorted: false, columnsChanged: true, hiddenColumns: false })).toBe(
      "Scans every page, not just this one · shown columns first",
    )
    expect(hint({ sorted: true, columnsChanged: false, hiddenColumns: false })).toBe(
      "Scans every page, not just this one · sort not applied",
    )
  })

  it("lists the shown result columns by position and name, or none when unchanged", () => {
    const columns = ["id", "name", "id"].map((name) => ({
      name,
      typeName: "INT",
      table: null,
      nullable: true,
    }))
    expect(resultExportColumns(columns, null)).toBeUndefined()
    expect(resultExportColumns(columns, layout({ sort: { col: 0, dir: "asc" } }))).toBeUndefined()
    expect(
      resultExportColumns(columns, layout({ order: [2, 0, 1], hidden: new Set([0]) })),
    ).toEqual([
      { index: 2, name: "id" },
      { index: 1, name: "name" },
    ])
    const names = ["pk", "sk", "n"]
    expect(itemExportLayout(names, layout({ order: [2, 0, 1], hidden: new Set([1]) }))).toEqual({
      order: ["n", "pk"],
      exclude: ["sk"],
    })
    expect(itemExportLayout(names, layout({ order: [1, 0, 2] }))).toEqual({
      order: ["sk", "pk", "n"],
      exclude: [],
    })
    expect(itemExportLayout(names, layout())).toBeUndefined()
  })

  it("orders the loaded rows as sorted on screen, leaving out rows to be inserted", () => {
    const rows: DisplayRow[] = [
      { ref: { kind: "existing", index: 0 }, cells: [], changed: [], deleted: false },
      { ref: { kind: "existing", index: 1 }, cells: [], changed: [], deleted: true },
      { ref: { kind: "insert", id: "n" }, cells: [], changed: [], deleted: false },
    ]
    expect(loadedRowOrder(rows, layout())).toBeUndefined()
    const sorted = layout({ sort: { col: 0, dir: "desc" } }, [1, 0, 2])
    expect(loadedRowOrder(rows, sorted)).toEqual([1, 0])
    // An order taken before the rows changed still exports every loaded row.
    expect(loadedRowOrder(rows, layout({ sort: { col: 0, dir: "asc" } }, [1]))).toEqual([1, 0])
  })
})
