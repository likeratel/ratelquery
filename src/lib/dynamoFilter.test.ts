import { describe, expect, it } from "vitest"
import type { Page } from "./dynamo"
import {
  addCondition,
  advancedPrefillNote,
  buildFilter,
  EMPTY_CONDITION,
  filteredPageNote,
  filterOpsFor,
  filterPartsText,
  isBlankCondition,
  removeCondition,
  switchFilterMode,
  updateCondition,
  wireValueText,
  type FilterCondition,
} from "./dynamoFilter"
import { EMPTY_FORM, parseNames, parseValues, type DynamoForm } from "./dynamoRequest"

const row = (patch: Partial<FilterCondition>): FilterCondition => ({ ...EMPTY_CONDITION, ...patch })

describe("buildFilter", () => {
  it("is empty without conditions", () => {
    expect(buildFilter([])).toEqual({ ok: true, value: { filter: "", names: {}, values: {} } })
  })

  it("joins every operator with AND using #fN / :fN placeholders", () => {
    const built = buildFilter([
      row({ attribute: "status", op: "eq", value: "open" }),
      row({ attribute: "total", op: "ge", valueType: "N", value: "10.5" }),
      row({ attribute: "title", op: "begins_with", value: "The" }),
      row({ attribute: "tags", op: "contains", value: "red" }),
      row({ attribute: "age", op: "between", valueType: "N", value: "1", valueTo: "9" }),
      row({ attribute: "email", op: "exists" }),
      row({ attribute: "deleted", op: "not_exists" }),
      row({ attribute: "active", op: "ne", valueType: "BOOL", value: "false" }),
    ])
    expect(built).toEqual({
      ok: true,
      value: {
        filter:
          "#f0 = :f0 AND #f1 >= :f1 AND begins_with(#f2, :f2) AND contains(#f3, :f3)" +
          " AND #f4 BETWEEN :f4 AND :f5 AND attribute_exists(#f5)" +
          " AND attribute_not_exists(#f6) AND #f7 <> :f6",
        names: {
          "#f0": "status",
          "#f1": "total",
          "#f2": "title",
          "#f3": "tags",
          "#f4": "age",
          "#f5": "email",
          "#f6": "deleted",
          "#f7": "active",
        },
        values: {
          ":f0": { S: "open" },
          ":f1": { N: "10.5" },
          ":f2": { S: "The" },
          ":f3": { S: "red" },
          ":f4": { N: "1" },
          ":f5": { N: "9" },
          ":f6": { BOOL: false },
        },
      },
    })
  })

  it("covers lt, le and gt", () => {
    const built = buildFilter([
      row({ attribute: "a", op: "lt", valueType: "N", value: "1" }),
      row({ attribute: "b", op: "le", valueType: "N", value: "2" }),
      row({ attribute: "c", op: "gt", value: "x" }),
    ])
    expect(built).toMatchObject({
      ok: true,
      value: { filter: "#f0 < :f0 AND #f1 <= :f1 AND #f2 > :f2" },
    })
  })

  it("reuses one name placeholder for an attribute used twice", () => {
    const built = buildFilter([
      row({ attribute: "n", op: "gt", valueType: "N", value: "1" }),
      row({ attribute: "n", op: "lt", valueType: "N", value: "5" }),
    ])
    expect(built).toEqual({
      ok: true,
      value: {
        filter: "#f0 > :f0 AND #f0 < :f1",
        names: { "#f0": "n" },
        values: { ":f0": { N: "1" }, ":f1": { N: "5" } },
      },
    })
  })

  it("never uses the backend's key placeholder prefix", () => {
    const built = buildFilter([row({ attribute: "dbk", value: "x" })])
    if (!built.ok) throw new Error(built.error)
    const keys = [...Object.keys(built.value.names), ...Object.keys(built.value.values)]
    expect(keys.every((k) => !k.slice(1).startsWith("dbk"))).toBe(true)
  })

  it("keeps string values as typed and trims attribute names", () => {
    expect(buildFilter([row({ attribute: " name ", value: " a b " })])).toEqual({
      ok: true,
      value: { filter: "#f0 = :f0", names: { "#f0": "name" }, values: { ":f0": { S: " a b " } } },
    })
  })

  it("writes numbers as plain literals", () => {
    const n = (value: string) => buildFilter([row({ attribute: "n", valueType: "N", value })])
    expect(n(" +5 ")).toMatchObject({ value: { values: { ":f0": { N: "5" } } } })
    expect(n(".5")).toMatchObject({ value: { values: { ":f0": { N: "0.5" } } } })
    expect(n("-.5")).toMatchObject({ value: { values: { ":f0": { N: "-0.5" } } } })
    expect(n("5.")).toMatchObject({ value: { values: { ":f0": { N: "5" } } } })
    expect(n("12345678901234567890")).toMatchObject({
      value: { values: { ":f0": { N: "12345678901234567890" } } },
    })
  })

  it("skips blank rows but rejects values without an attribute", () => {
    expect(buildFilter([EMPTY_CONDITION, row({ attribute: "a", value: "x" })])).toEqual({
      ok: true,
      value: { filter: "#f0 = :f0", names: { "#f0": "a" }, values: { ":f0": { S: "x" } } },
    })
    expect(buildFilter([row({ attribute: " ", value: "x" })])).toEqual({
      ok: false,
      error: "Filter condition 1: enter an attribute name",
    })
  })

  it("names the row and attribute in value errors", () => {
    expect(buildFilter([row({ attribute: "a", value: "x" }), row({ attribute: "b" })])).toEqual({
      ok: false,
      error: "Filter condition 2 (b): enter a value",
    })
    expect(buildFilter([row({ attribute: "n", valueType: "N", value: "abc" })])).toEqual({
      ok: false,
      error: 'Filter condition 1 (n): "abc" isn\'t a number',
    })
    expect(
      buildFilter([row({ attribute: "n", op: "between", valueType: "N", value: "1" })]),
    ).toEqual({ ok: false, error: "Filter condition 1 (n) upper bound: enter a value" })
    expect(buildFilter([row({ attribute: "b", valueType: "BOOL", value: "yes" })])).toMatchObject({
      ok: false,
      error: /true or false/,
    })
  })

  it("rejects operators the value type can't take", () => {
    expect(
      buildFilter([row({ attribute: "n", op: "begins_with", valueType: "N", value: "1" })]),
    ).toMatchObject({ ok: false, error: /begins with doesn't work with number values/ })
    expect(
      buildFilter([row({ attribute: "b", op: "lt", valueType: "BOOL", value: "true" })]),
    ).toMatchObject({ ok: false, error: /Filter condition 1 \(b\)/ })
  })

  it("produces names and values the advanced fields parse back unchanged", () => {
    const built = buildFilter([
      row({ attribute: "status", value: 'say "hi" 123456789012345678901' }),
      row({ attribute: "n", valueType: "N", value: "12345678901234567890" }),
      row({ attribute: "ok", valueType: "BOOL", value: "true" }),
    ])
    if (!built.ok) throw new Error(built.error)
    const text = filterPartsText(built.value)
    expect(text.filter).toBe(built.value.filter)
    expect(parseNames(text.names)).toEqual({ ok: true, value: built.value.names })
    expect(parseValues(text.values)).toEqual({ ok: true, value: built.value.values })
  })
})

describe("isBlankCondition", () => {
  it("looks only at the fields the row shows", () => {
    expect(isBlankCondition(EMPTY_CONDITION)).toBe(true)
    expect(isBlankCondition(row({ op: "exists", value: "left over" }))).toBe(true)
    expect(isBlankCondition(row({ valueTo: "left over" }))).toBe(true)
    expect(isBlankCondition(row({ valueType: "BOOL", value: "true" }))).toBe(true)
    expect(isBlankCondition(row({ valueType: "BOOL", value: "false" }))).toBe(false)
    expect(isBlankCondition(row({ op: "between", valueTo: "9" }))).toBe(false)
    expect(isBlankCondition(row({ value: "x" }))).toBe(false)
    expect(isBlankCondition(row({ attribute: "a" }))).toBe(false)
  })

  it("lets buildFilter skip rows with only hidden or default values", () => {
    expect(
      buildFilter([
        row({ op: "exists", value: "x" }),
        row({ valueType: "BOOL", value: "true" }),
        row({ valueTo: "9" }),
      ]),
    ).toEqual({ ok: true, value: { filter: "", names: {}, values: {} } })
  })
})

describe("filterOpsFor", () => {
  it("limits operators by value type", () => {
    expect(filterOpsFor("S")).toContain("begins_with")
    expect(filterOpsFor("N")).not.toContain("begins_with")
    expect(filterOpsFor("N")).toContain("between")
    expect(filterOpsFor("BOOL")).toEqual(["eq", "ne", "exists", "not_exists"])
  })
})

describe("switchFilterMode", () => {
  const form = (patch: Partial<DynamoForm>): DynamoForm => ({ ...EMPTY_FORM, ...patch })
  const conditions = [row({ attribute: "status", value: "open" })]

  it("fills empty advanced fields from the builder", () => {
    expect(switchFilterMode(form({ conditions }), "advanced")).toEqual({
      filterMode: "advanced",
      filter: "#f0 = :f0",
      names: "#f0 = status",
      values: ':f0 = "open"',
    })
  })

  it("keeps advanced text the user already wrote", () => {
    expect(switchFilterMode(form({ conditions, names: "#s = status" }), "advanced")).toEqual({
      filterMode: "advanced",
    })
  })

  it("only switches when the builder is empty or invalid", () => {
    expect(switchFilterMode(form({}), "advanced")).toEqual({ filterMode: "advanced" })
    const invalid = [row({ attribute: "a" })]
    expect(switchFilterMode(form({ conditions: invalid }), "advanced")).toEqual({
      filterMode: "advanced",
    })
  })

  it("returns to the builder without touching either side", () => {
    const advanced = form({ conditions, filterMode: "advanced", filter: "#x = :x" })
    expect(switchFilterMode(advanced, "builder")).toEqual({ filterMode: "builder" })
    expect(switchFilterMode(advanced, "advanced")).toEqual({})
  })
})

describe("advancedPrefillNote", () => {
  const form = (patch: Partial<DynamoForm>): DynamoForm => ({
    ...EMPTY_FORM,
    filterMode: "advanced",
    ...patch,
  })

  it("explains empty advanced fields when the builder couldn't fill them", () => {
    expect(advancedPrefillNote(form({ conditions: [row({ attribute: "a" })] }))).toBe(
      "The conditions couldn't be copied here: Filter condition 1 (a): enter a value",
    )
  })

  it("says nothing once there is text, the builder is fine, or the builder is showing", () => {
    const invalid = [row({ attribute: "a" })]
    expect(advancedPrefillNote(form({ conditions: invalid, filter: "#a = :a" }))).toBeNull()
    expect(advancedPrefillNote(form({ conditions: [] }))).toBeNull()
    expect(advancedPrefillNote(form({ conditions: invalid, filterMode: "builder" }))).toBeNull()
  })
})

describe("condition rows", () => {
  it("adds, updates and removes rows without changing the input", () => {
    const start: readonly FilterCondition[] = Object.freeze([row({ attribute: "a" })])
    const added = addCondition(start)
    expect(added).toEqual([row({ attribute: "a" }), EMPTY_CONDITION])
    expect(updateCondition(added, 1, { attribute: "b" })[1]).toEqual(row({ attribute: "b" }))
    expect(removeCondition(added, 0)).toEqual([EMPTY_CONDITION])
    expect(start).toEqual([row({ attribute: "a" })])
  })

  it("keeps the operator valid when the value type changes", () => {
    const begins = [row({ attribute: "a", op: "begins_with", value: "x" })]
    expect(updateCondition(begins, 0, { valueType: "N" })[0]).toEqual(
      row({ attribute: "a", op: "eq", valueType: "N", value: "x" }),
    )
    const between = [row({ attribute: "a", op: "between", value: "1", valueTo: "2" })]
    expect(updateCondition(between, 0, { valueType: "BOOL" })[0]).toEqual(
      row({ attribute: "a", op: "eq", valueType: "BOOL", value: "true" }),
    )
    const bool = [row({ attribute: "a", op: "exists", valueType: "BOOL", value: "false" })]
    expect(updateCondition(bool, 0, { valueType: "S" })[0]).toEqual(
      row({ attribute: "a", op: "exists", valueType: "S", value: "" }),
    )
  })
})

describe("wireValueText", () => {
  it("quotes strings and leaves numbers and booleans bare", () => {
    expect(wireValueText({ S: 'a"b' })).toBe('"a\\"b"')
    expect(wireValueText({ N: "1.50" })).toBe("1.50")
    expect(wireValueText({ BOOL: true })).toBe("true")
    expect(wireValueText({ NULL: true })).toBe("null")
    expect(wireValueText({ B: "AAE=" })).toBe('base64 "AAE="')
    expect(wireValueText({ L: [{ N: "1" }] })).toBe("[1]")
  })
})

describe("filteredPageNote", () => {
  const page = (count: number, scannedCount: number, more: boolean): Page => ({
    items: [],
    lastKey: more ? { pk: { S: "k" } } : null,
    count,
    scannedCount,
    elapsedMs: 1,
  })

  it("explains a filtered page with more to read", () => {
    expect(filteredPageNote(page(0, 100, true))).toBe(
      "0 of 100 read matched the filter; more may be on the next page",
    )
    expect(filteredPageNote(page(3, 1000, true))).toBe(
      `3 of ${(1000).toLocaleString()} read matched the filter; more may be on the next page`,
    )
  })

  it("stays quiet on the last page or an unfiltered one", () => {
    expect(filteredPageNote(page(0, 100, false))).toBeNull()
    expect(filteredPageNote(page(100, 100, true))).toBeNull()
  })
})
