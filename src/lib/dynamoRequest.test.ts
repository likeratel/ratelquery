import { describe, expect, it } from "vitest"
import type { TableDescription } from "./dynamo"
import { EMPTY_CONDITION, type FilterCondition } from "./dynamoFilter"
import {
  buildDynamoRequest,
  describeDynamoRequest,
  edgeSpaceWarning,
  EMPTY_FORM,
  keyValueToWire,
  parseLimit,
  parseNames,
  parseValues,
  withStartKey,
  type DynamoForm,
} from "./dynamoRequest"

const description: TableDescription = {
  name: "orders",
  status: "ACTIVE",
  keySchema: { hash: { name: "pk", type: "S" }, range: { name: "sk", type: "N" } },
  indexes: [
    {
      name: "by_blob",
      kind: "gsi",
      keySchema: { hash: { name: "bin", type: "B" }, range: { name: "title", type: "S" } },
      projection: "all",
    },
    {
      name: "by_status",
      kind: "gsi",
      keySchema: { hash: { name: "status", type: "S" }, range: null },
      projection: "keys_only",
    },
  ],
  itemCount: 10,
  sizeBytes: 100,
  billingMode: "PAY_PER_REQUEST",
}

const form = (patch: Partial<DynamoForm>): DynamoForm => ({ ...EMPTY_FORM, ...patch })
const query = (patch: Partial<DynamoForm>) =>
  buildDynamoRequest({ table: "orders", mode: "query", form: form(patch), description })

describe("key values", () => {
  it("converts by key type", () => {
    expect(keyValueToWire(" a ", "S", "pk")).toEqual({ ok: true, value: { S: " a " } })
    expect(keyValueToWire(" 12.5 ", "N", "sk")).toEqual({ ok: true, value: { N: "12.5" } })
    expect(keyValueToWire("AAE=", "B", "bin")).toEqual({ ok: true, value: { B: "AAE=" } })
    expect(keyValueToWire("abc", "N", "sk")).toMatchObject({ ok: false })
    expect(keyValueToWire("@@", "B", "bin")).toMatchObject({ ok: false })
    expect(keyValueToWire("", "S", "pk")).toEqual({ ok: false, error: "Enter a value for pk" })
  })
})

describe("names and values", () => {
  it("parses one placeholder per line", () => {
    expect(parseNames("#s = status\n\n #n=name ")).toEqual({
      ok: true,
      value: { "#s": "status", "#n": "name" },
    })
    expect(parseNames("s = status")).toMatchObject({ ok: false, error: /start with #/ })
    expect(parseNames("#s = a\n#s = b")).toMatchObject({ ok: false, error: /twice/ })
  })

  it("parses plain JSON values and keeps exact numeric literals", () => {
    expect(parseValues(':s = "open"\n:n = 12345678901234567890\n:b = true\n:l = [1]')).toEqual({
      ok: true,
      value: {
        ":s": { S: "open" },
        ":n": { N: "12345678901234567890" },
        ":b": { BOOL: true },
        ":l": { L: [{ N: "1" }] },
      },
    })
    expect(parseValues(":s = open")).toMatchObject({ ok: false, error: /isn't valid JSON/ })
  })

  it("bounds the limit", () => {
    expect(parseLimit("")).toEqual({ ok: true, value: 100 })
    expect(parseLimit("", 250)).toEqual({ ok: true, value: 250 })
    expect(parseLimit("30", 250)).toEqual({ ok: true, value: 30 })
    expect(parseLimit("1000")).toEqual({ ok: true, value: 1000 })
    expect(parseLimit("1001")).toMatchObject({ ok: false })
    expect(parseLimit("2.5")).toMatchObject({ ok: false })
    expect(parseLimit(" 25 ")).toEqual({ ok: true, value: 25 })
    for (const text of ["1e2", "0x10", "1.0", "+5", "-1", "0"]) {
      expect(parseLimit(text)).toMatchObject({ ok: false })
    }
  })
})

describe("buildDynamoRequest", () => {
  it("builds a scan with optional parts only when set", () => {
    expect(
      buildDynamoRequest({ table: "orders", mode: "scan", form: EMPTY_FORM, description: null }),
    ).toEqual({ ok: true, value: { scan: { table: "orders", limit: 100 } } })
    const filtered = buildDynamoRequest({
      table: "orders",
      mode: "scan",
      form: form({
        filterMode: "advanced",
        filter: " #s = :s ",
        names: "#s = status",
        values: ':s = "open"',
        limit: "5",
      }),
      description: null,
    })
    expect(filtered).toEqual({
      ok: true,
      value: {
        scan: {
          table: "orders",
          filter: "#s = :s",
          names: { "#s": "status" },
          values: { ":s": { S: "open" } },
          limit: 5,
        },
      },
    })
  })

  it("converts hash and range values with the table key types", () => {
    expect(query({ hash: "user#1", rangeOp: "ge", rangeValue: "10" })).toEqual({
      ok: true,
      value: {
        query: {
          table: "orders",
          hash: { S: "user#1" },
          range: { op: "ge", value: { N: "10" } },
          limit: 100,
        },
      },
    })
  })

  it("builds between with both bounds and descending order", () => {
    const built = query({
      hash: "u",
      rangeOp: "between",
      rangeValue: "1",
      rangeTo: "9",
      scanForward: false,
    })
    expect(built).toMatchObject({
      ok: true,
      value: {
        query: { range: { op: "between", from: { N: "1" }, to: { N: "9" } }, scanForward: false },
      },
    })
    expect(query({ hash: "u", rangeOp: "between", rangeValue: "1" })).toMatchObject({
      ok: false,
      error: /upper bound/,
    })
  })

  it("uses the index key schema and checks begins_with", () => {
    expect(
      query({ index: "by_blob", hash: "AAE=", rangeOp: "begins_with", rangeValue: "Th" }),
    ).toEqual({
      ok: true,
      value: {
        query: {
          table: "orders",
          index: "by_blob",
          hash: { B: "AAE=" },
          range: { op: "begins_with", value: { S: "Th" } },
          limit: 100,
        },
      },
    })
    expect(query({ hash: "u", rangeOp: "begins_with", rangeValue: "1" })).toMatchObject({
      ok: false,
      error: /string or binary/,
    })
    expect(query({ index: "by_status", hash: "open", rangeOp: "eq" })).toMatchObject({
      ok: false,
      error: /no sort key/,
    })
    expect(query({ index: "missing", hash: "x" })).toMatchObject({ ok: false })
    expect(query({ index: "by_status", hash: "open", scanForward: false })).toEqual({
      ok: true,
      value: { query: { table: "orders", index: "by_status", hash: { S: "open" }, limit: 100 } },
    })
  })

  it("needs the description and a hash value for queries", () => {
    expect(
      buildDynamoRequest({ table: "t", mode: "query", form: EMPTY_FORM, description: null }),
    ).toMatchObject({ ok: false, error: /still loading/ })
    expect(query({})).toMatchObject({ ok: false, error: /partition key pk/ })
  })

  it("sends the builder's filter in the same shape as the advanced fields", () => {
    const conditions: FilterCondition[] = [
      { ...EMPTY_CONDITION, attribute: "status", value: "open" },
      { ...EMPTY_CONDITION, attribute: "total", op: "gt", valueType: "N", value: "5" },
    ]
    const scan = (patch: Partial<DynamoForm>) =>
      buildDynamoRequest({ table: "orders", mode: "scan", form: form(patch), description: null })
    const fromBuilder = scan({ conditions, filter: "ignored", names: "#x = y" })
    const fromText = scan({
      filterMode: "advanced",
      conditions,
      filter: "#f0 = :f0 AND #f1 > :f1",
      names: "#f0 = status\n#f1 = total",
      values: ':f0 = "open"\n:f1 = 5',
    })
    expect(fromBuilder).toEqual({
      ok: true,
      value: {
        scan: {
          table: "orders",
          filter: "#f0 = :f0 AND #f1 > :f1",
          names: { "#f0": "status", "#f1": "total" },
          values: { ":f0": { S: "open" }, ":f1": { N: "5" } },
          limit: 100,
        },
      },
    })
    expect(fromText).toEqual(fromBuilder)
    expect(query({ hash: "u", conditions: [{ ...EMPTY_CONDITION, attribute: "a" }] })).toEqual({
      ok: false,
      error: "Filter condition 1 (a): enter a value",
    })
  })

  it("refuses key attributes in a query's filter conditions", () => {
    const on = (attribute: string): FilterCondition[] => [
      { ...EMPTY_CONDITION, attribute, value: "1" },
    ]
    expect(query({ hash: "u", conditions: on("sk") })).toEqual({
      ok: false,
      error: "sk is the sort key; set it in the Key row",
    })
    expect(query({ hash: "u", conditions: on(" pk ") })).toEqual({
      ok: false,
      error: "pk is the partition key; set it in the Key row",
    })
    expect(query({ index: "by_blob", hash: "AAE=", conditions: on("title") })).toEqual({
      ok: false,
      error: "title is the sort key; set it in the Key row",
    })
    // The table's own keys are plain attributes on an index with other keys.
    expect(query({ index: "by_status", hash: "open", conditions: on("sk") })).toMatchObject({
      ok: true,
    })
    expect(
      buildDynamoRequest({
        table: "orders",
        mode: "scan",
        form: form({ conditions: on("pk") }),
        description,
      }),
    ).toMatchObject({ ok: true, value: { scan: { names: { "#f0": "pk" } } } })
    // Advanced mode sends the user's expression as written; the hidden builder rows don't count.
    expect(
      query({ hash: "u", filterMode: "advanced", conditions: on("sk"), filter: "#a = :a" }),
    ).toMatchObject({ ok: true, value: { query: { filter: "#a = :a" } } })
  })

  it("adds the start key without touching the original request", () => {
    const base = { scan: { table: "t", limit: 10 } }
    expect(withStartKey(base, { pk: { S: "a" } })).toEqual({
      scan: { table: "t", limit: 10, startKey: { pk: { S: "a" } } },
    })
    expect(withStartKey(base, null)).toEqual(base)
    expect(base).toEqual({ scan: { table: "t", limit: 10 } })
  })
})

describe("edgeSpaceWarning", () => {
  it("flags string values with leading or trailing spaces", () => {
    expect(edgeSpaceWarning(" a", "S")).toMatch(/space/)
    expect(edgeSpaceWarning("a ", "S")).toMatch(/space/)
    expect(edgeSpaceWarning("a b", "S")).toBeNull()
    expect(edgeSpaceWarning("   ", "S")).toBeNull()
    expect(edgeSpaceWarning(" 1 ", "N")).toBeNull()
  })
})

describe("describeDynamoRequest", () => {
  const schema = description.keySchema
  const describeForm = (mode: "scan" | "query", patch: Partial<DynamoForm>) => {
    const built = buildDynamoRequest({ table: "orders", mode, form: form(patch), description })
    if (!built.ok) throw new Error(built.error)
    const index = patch.index ?? ""
    const keys =
      index === "" ? schema : description.indexes.find((i) => i.name === index)!.keySchema
    return describeDynamoRequest(built.value, keys)
  }

  it("reads a query with key condition, filter, order and limit", () => {
    expect(
      describeForm("query", {
        hash: "u1",
        rangeOp: "between",
        rangeValue: "1",
        rangeTo: "9",
        scanForward: false,
        conditions: [
          { ...EMPTY_CONDITION, attribute: "status", value: "open" },
          { ...EMPTY_CONDITION, attribute: "email", op: "exists" },
        ],
      }),
    ).toBe(
      'pk = "u1" AND sk BETWEEN 1 AND 9 · sk descending · ' +
        'filter: status = "open" AND attribute_exists(email) · limit 100',
    )
  })

  it("names the operator of every sort key condition", () => {
    const cases: [DynamoForm["rangeOp"], string][] = [
      ["eq", "sk = 3"],
      ["lt", "sk < 3"],
      ["le", "sk <= 3"],
      ["gt", "sk > 3"],
      ["ge", "sk >= 3"],
    ]
    for (const [rangeOp, text] of cases) {
      expect(describeForm("query", { hash: "u", rangeOp, rangeValue: "3" })).toBe(
        `pk = "u" AND ${text} · limit 100`,
      )
    }
    expect(
      describeForm("query", {
        index: "by_blob",
        hash: "AAE=",
        rangeOp: "begins_with",
        rangeValue: "Th",
      }),
    ).toBe('index by_blob · bin = base64 "AAE=" AND begins_with(title, "Th") · limit 100')
  })

  it("reads a scan and an advanced filter with its placeholders filled in", () => {
    expect(describeForm("scan", {})).toBe("every item · limit 100")
    expect(
      describeForm("scan", {
        filterMode: "advanced",
        filter: "#s IN (:a, :b) AND #missing = :nope",
        names: "#s = status",
        values: ':a = "open"\n:b = 2',
        limit: "5",
      }),
    ).toBe('every item · filter: status IN ("open", 2) AND #missing = :nope · limit 5')
  })

  it("falls back to generic key names without a schema", () => {
    expect(
      describeDynamoRequest(
        { query: { table: "t", hash: { S: "a" }, range: { op: "eq", value: { N: "1" } } } },
        null,
      ),
    ).toBe('partition key = "a" AND sort key = 1')
  })
})
