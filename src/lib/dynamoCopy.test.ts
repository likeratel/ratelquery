import { describe, expect, it } from "vitest"
import type { Item, KeySchema } from "./dynamo"
import { itemsJsonLabel, itemsJsonText, shownItems } from "./dynamoCopy"
import { EMPTY_DYNAMO_EDITS, stageCellEdit } from "./dynamoEdits"
import { itemToPlain } from "./dynamoJson"

const schema: KeySchema = { hash: { name: "pk", type: "S" }, range: null }

const item: Item = {
  pk: { S: "u1" },
  n: { N: "12.5" },
  ok: { BOOL: false },
  gone: { NULL: true },
  bin: { B: "AAH/" },
  tags: { SS: ["a", "b"] },
  scores: { NS: ["1", "2.5"] },
  meta: { M: { list: { L: [{ S: "x" }, { N: "-3" }, { M: {} }] }, empty: { L: [] } } },
}

describe("itemsJsonText", () => {
  it("writes one item as the same plain JSON object the JSON view shows", () => {
    expect(itemsJsonText([item])).toBe(JSON.stringify(itemToPlain(item), null, 2))
    expect(JSON.parse(itemsJsonText([item]))).toEqual(itemToPlain(item))
  })

  it("writes several items as an array, in the given order", () => {
    const other: Item = { pk: { S: "u2" } }
    const text = itemsJsonText([other, item])
    expect(text).toBe(JSON.stringify([itemToPlain(other), itemToPlain(item)], null, 2))
  })

  it("keeps every digit of numbers beyond double precision", () => {
    const big: Item = {
      id: { N: "12345678901234567890123456789012345678" },
      tiny: { N: "0.10000000000000000000001" },
      set: { NS: ["9007199254740993"] },
    }
    const text = itemsJsonText([big])
    expect(text).toContain('"id": 12345678901234567890123456789012345678')
    expect(text).toContain('"tiny": 0.10000000000000000000001')
    expect(text).toContain("9007199254740993")
    expect(() => JSON.parse(text)).not.toThrow()
  })

  it("writes typed number forms JSON doesn't allow as literals of the same value", () => {
    const text = (n: string) => itemsJsonText([{ n: { N: n } }])
    expect(text("+5")).toBe('{\n  "n": 5\n}')
    expect(text("007")).toBe('{\n  "n": 7\n}')
    expect(text(".5")).toBe('{\n  "n": 5e-1\n}')
    expect(text("5.")).toBe('{\n  "n": 5\n}')
    expect(text("-0.50")).toBe('{\n  "n": -0.50\n}')
    for (const n of ["+5", "007", ".5", "5.", "1.20E+3"]) {
      expect(JSON.parse(text(n)).n).toBe(Number(n))
    }
  })

  it("writes text that isn't a number as a string", () => {
    expect(itemsJsonText([{ n: { N: "abc" } }])).toBe('{\n  "n": "abc"\n}')
  })

  it("labels the copy by what it writes", () => {
    expect(itemsJsonLabel(1)).toBe("Copy item as JSON")
    expect(itemsJsonLabel(3)).toBe("Copy 3 items as JSON array")
  })
})

describe("shownItems", () => {
  it("applies pending inline edits and keeps the given order", () => {
    const staged = stageCellEdit(EMPTY_DYNAMO_EDITS, { item, schema, name: "n", text: "13" })
    if (!staged.ok) throw new Error(staged.error)
    const other: Item = { pk: { S: "u2" } }
    const shown = shownItems([item, other], [1, 0, 7], staged.value, schema)
    expect(shown).toHaveLength(2)
    expect(shown[0]).toBe(other)
    expect(shown[1].n).toEqual({ N: "13" })
    expect(item.n).toEqual({ N: "12.5" })
  })
})
