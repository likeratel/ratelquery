import { describe, expect, it } from "vitest"
import { copyMenuItems, type CopyMenuOptions } from "./copyMenuItems"

const base: CopyMenuOptions = {
  targetCount: 2,
  hasCell: true,
  selection: { selected: 2, total: 5 },
  onCopy: () => {},
  onSelectAll: () => {},
  onClearSelection: () => {},
}

describe("copyMenuItems", () => {
  it("puts extra copy items after the built-in ones, before the selection items", () => {
    const extra = { id: "copy-items-json", label: "Copy 2 items as JSON array", onSelect: () => {} }
    const items = copyMenuItems({ ...base, extraItems: [extra] })
    expect(items.map((item) => item.id)).toEqual([
      "copy-rows",
      "copy-rows-with-names",
      "copy-cell",
      "copy-items-json",
      "select-all",
      "clear-selection",
    ])
    expect(items[3]).toMatchObject({ separatorBefore: true, label: extra.label })
    expect(extra).not.toHaveProperty("separatorBefore")
  })

  it("adds extra items to a grid without row selection too", () => {
    const extra = { id: "x", label: "X", onSelect: () => {} }
    const items = copyMenuItems({ ...base, selection: null, extraItems: [extra] })
    expect(items.map((item) => item.id)).toEqual([
      "copy-rows",
      "copy-rows-with-names",
      "copy-cell",
      "x",
    ])
  })
})
