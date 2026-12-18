import { describe, expect, it } from "vitest"
import { defaultView, setColumnHidden, type GridView } from "../../lib/gridView"
import type { ColumnInfo } from "../../lib/mysql"
import { columnListItems, headerMenuItems } from "./columnMenuItems"

const columns: ColumnInfo[] = ["id", "name"].map((name) => ({
  name,
  typeName: "INT",
  table: null,
  nullable: true,
}))

/** Applies each change to a running view, like the grid's state setter. */
function recorder(start: GridView) {
  let view = start
  return {
    onChange: (change: (current: GridView) => GridView) => {
      view = change(view)
    },
    get view() {
      return view
    },
  }
}

describe("column menu items", () => {
  it("lists every column as a checkbox that keeps the menu open", () => {
    const items = columnListItems({ columns, view: defaultView(2), onChange: () => {} })
    const checks = items.filter((item) => item.checked !== undefined)
    expect(checks.map((item) => [item.label, item.checked, item.keepOpen])).toEqual([
      ["id", true, true],
      ["name", true, true],
    ])
    expect(items.find((item) => item.id === "show-all-columns")?.disabled).toBe(true)
    expect(items.find((item) => item.id === "reset-columns")?.disabled).toBe(true)
  })

  it("won't uncheck the last column on screen", () => {
    const view = setColumnHidden(defaultView(2), 0, true)
    const items = columnListItems({ columns, view, onChange: () => {} })
    expect(items.find((item) => item.id === "column-1")?.disabled).toBe(true)
    expect(items.find((item) => item.id === "column-0")).toMatchObject({ checked: false })
  })

  it("toggles, shows all and resets through the view update", () => {
    const state = recorder(defaultView(2))
    const pick = (id: string) =>
      columnListItems({ columns, view: state.view, onChange: state.onChange })
        .find((item) => item.id === id)
        ?.onSelect()
    pick("column-0")
    expect([...state.view.hidden]).toEqual([0])
    pick("show-all-columns")
    expect(state.view.hidden.size).toBe(0)
    state.onChange((view) => ({ ...view, order: [1, 0], sort: { col: 1, dir: "asc" } }))
    pick("reset-columns")
    expect(state.view).toEqual(defaultView(2))
  })

  it("puts a header's sort and hide items above the list", () => {
    const state = recorder(defaultView(2))
    const items = headerMenuItems({ columns, view: state.view, onChange: state.onChange, col: 1 })
    expect(items.slice(0, 4).map((item) => item.id)).toEqual([
      "sort-asc",
      "sort-desc",
      "sort-clear",
      "hide-column",
    ])
    items.find((item) => item.id === "sort-desc")?.onSelect()
    expect(state.view.sort).toEqual({ col: 1, dir: "desc" })
    items.find((item) => item.id === "hide-column")?.onSelect()
    expect([...state.view.hidden]).toEqual([1])
  })
})
