import type {
  AttributeValue,
  DynamoExportRequest,
  Item,
  KeySchema,
  KeyType,
  QueryRequest,
  RangeCondition,
  ScanRequest,
  TableDescription,
} from "./dynamo"
import {
  canonicalDecimal,
  inexactNumberLiterals,
  isBase64,
  plainToWire,
  type PlainValue,
  type Result,
} from "./dynamoJson"
import {
  buildFilter,
  conditionAttributes,
  wireValueText,
  type FilterCondition,
  type FilterMode,
  type FilterParts,
} from "./dynamoFilter"

export type DynamoMode = "scan" | "query"
export type RangeOp = RangeCondition["op"]

export const RANGE_OPS: readonly { op: RangeOp; label: string }[] = [
  { op: "eq", label: "=" },
  { op: "lt", label: "<" },
  { op: "le", label: "≤" },
  { op: "gt", label: ">" },
  { op: "ge", label: "≥" },
  { op: "begins_with", label: "begins with" },
  { op: "between", label: "between" },
]

/** Raw text of the scan / query form. Everything is converted only when a request is built. */
export interface DynamoForm {
  /** Index name; empty string targets the table itself. */
  index: string
  hash: string
  /** Empty string means no sort key condition. */
  rangeOp: RangeOp | ""
  rangeValue: string
  rangeTo: string
  /** Which filter input the request uses; the other one keeps its text. */
  filterMode: FilterMode
  /** Filter builder rows, joined with AND. */
  conditions: readonly FilterCondition[]
  /** Advanced mode: raw filter expression. */
  filter: string
  /** Advanced mode: one `#name = attribute` per line. */
  names: string
  /** Advanced mode: one `:value = JSON` per line. */
  values: string
  limit: string
  scanForward: boolean
}

export const DEFAULT_LIMIT = 100
export const MAX_LIMIT = 1000

export const EMPTY_FORM: DynamoForm = {
  index: "",
  hash: "",
  rangeOp: "",
  rangeValue: "",
  rangeTo: "",
  filterMode: "builder",
  conditions: [],
  filter: "",
  names: "",
  values: "",
  limit: String(DEFAULT_LIMIT),
  scanForward: true,
}

const ok = <T>(value: T): Result<T> => ({ ok: true, value })
const fail = <T>(error: string): Result<T> => ({ ok: false, error })

/** Key schema of the table or of one of its indexes; null when the index doesn't exist. */
export function indexKeySchema(description: TableDescription, index: string): KeySchema | null {
  if (index === "") return description.keySchema
  return description.indexes.find((i) => i.name === index)?.keySchema ?? null
}

/** Why a typed string value deserves a second look: leading or trailing spaces are kept. */
export function edgeSpaceWarning(text: string, type: KeyType | "BOOL"): string | null {
  if (type !== "S" || text.trim() === "" || text === text.trim()) return null
  return "Starts or ends with a space; spaces are part of the value"
}

/** Converts the text typed for a key attribute into a wire value of the key's type. */
export function keyValueToWire(text: string, type: KeyType, label: string): Result<AttributeValue> {
  if (type === "S") return text === "" ? fail(`Enter a value for ${label}`) : ok({ S: text })
  const trimmed = text.trim()
  if (trimmed === "") return fail(`Enter a value for ${label}`)
  if (type === "N") {
    return canonicalDecimal(trimmed) === null
      ? fail(`${label} is a number key; "${trimmed}" isn't a number`)
      : ok({ N: trimmed })
  }
  return isBase64(trimmed)
    ? ok({ B: trimmed })
    : fail(`${label} is a binary key; enter base64 text`)
}

interface Line {
  key: string
  value: string
  line: number
}

function splitLines(text: string, prefix: "#" | ":", what: string): Result<Line[]> {
  const lines: Line[] = []
  const rows = text.split("\n")
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i].trim()
    if (row === "") continue
    const eq = row.indexOf("=")
    const key = (eq === -1 ? row : row.slice(0, eq)).trim()
    if (eq === -1) return fail(`${what} line ${i + 1}: use ${prefix}placeholder = value`)
    if (!key.startsWith(prefix) || key.length < 2) {
      return fail(`${what} line ${i + 1}: placeholders start with ${prefix}`)
    }
    if (lines.some((l) => l.key === key)) return fail(`${what}: ${key} is defined twice`)
    lines.push({ key, value: row.slice(eq + 1).trim(), line: i + 1 })
  }
  return ok(lines)
}

/** Parses `#n = attr` lines into ExpressionAttributeNames. */
export function parseNames(text: string): Result<Record<string, string>> {
  const lines = splitLines(text, "#", "Names")
  if (!lines.ok) return lines
  const empty = lines.value.find((l) => l.value === "")
  if (empty) return fail(`Names line ${empty.line}: enter the attribute name for ${empty.key}`)
  return ok(Object.fromEntries(lines.value.map((l) => [l.key, l.value])))
}

const NUMBER_LITERAL = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/

/** Plain JSON value text to a wire attribute. Bare numeric literals keep their exact digits. */
export function valueTextToWire(text: string): Result<AttributeValue> {
  if (NUMBER_LITERAL.test(text)) return ok({ N: text })
  let parsed: PlainValue
  try {
    parsed = JSON.parse(text) as PlainValue
  } catch {
    return fail(`${text || "(empty)"} isn't valid JSON; quote strings like "text"`)
  }
  const inexact = inexactNumberLiterals(text)
  if (inexact.length > 0) return fail(`${inexact[0]} is too precise; write it as a bare number`)
  return ok(plainToWire(parsed))
}

/** Parses `:v = JSON` lines into ExpressionAttributeValues. */
export function parseValues(text: string): Result<Record<string, AttributeValue>> {
  const lines = splitLines(text, ":", "Values")
  if (!lines.ok) return lines
  const entries: [string, AttributeValue][] = []
  for (const line of lines.value) {
    const value = valueTextToWire(line.value)
    if (!value.ok) return fail(`Values line ${line.line} (${line.key}): ${value.error}`)
    entries.push([line.key, value.value])
  }
  return ok(Object.fromEntries(entries))
}

/** Parses the page size; an empty field means `fallback` (the configured default page size). */
export function parseLimit(text: string, fallback: number = DEFAULT_LIMIT): Result<number> {
  const trimmed = text.trim()
  if (trimmed === "") return ok(fallback)
  // Digits only: Number() would also accept "1e2", "0x10" or "1.0".
  const value = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN
  if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
    return fail(`Limit must be a whole number from 1 to ${MAX_LIMIT}`)
  }
  return ok(value)
}

interface CommonParts {
  index?: string
  filter?: string
  names?: Record<string, string>
  values?: Record<string, AttributeValue>
  limit: number
}

/** Filter, names and values from the builder or from the advanced fields. */
function filterParts(form: DynamoForm): Result<FilterParts> {
  if (form.filterMode === "builder") return buildFilter(form.conditions)
  const names = parseNames(form.names)
  if (!names.ok) return names
  const values = parseValues(form.values)
  if (!values.ok) return values
  return ok({ filter: form.filter.trim(), names: names.value, values: values.value })
}

function commonParts(form: DynamoForm, defaultLimit?: number): Result<CommonParts> {
  const parts = filterParts(form)
  if (!parts.ok) return parts
  const { filter, names, values } = parts.value
  const limit = parseLimit(form.limit, defaultLimit)
  if (!limit.ok) return limit
  return ok({
    ...(form.index ? { index: form.index } : {}),
    ...(filter ? { filter } : {}),
    ...(Object.keys(names).length > 0 ? { names } : {}),
    ...(Object.keys(values).length > 0 ? { values } : {}),
    limit: limit.value,
  })
}

function rangeCondition(form: DynamoForm, schema: KeySchema): Result<RangeCondition | undefined> {
  if (form.rangeOp === "") return ok(undefined)
  const range = schema.range
  if (!range) return fail("This index has no sort key")
  const label = `sort key ${range.name}`
  if (form.rangeOp === "begins_with" && range.type === "N") {
    return fail("begins with needs a string or binary sort key")
  }
  const value = keyValueToWire(form.rangeValue, range.type, label)
  if (!value.ok) return value
  if (form.rangeOp !== "between") return ok({ op: form.rangeOp, value: value.value })
  const to = keyValueToWire(form.rangeTo, range.type, `the upper bound of ${label}`)
  if (!to.ok) return to
  return ok({ op: "between", from: value.value, to: to.value })
}

/**
 * A Query's filter can't use the key attributes; DynamoDB rejects it. Checked for builder rows,
 * which name attributes directly, so the message can point to the Key row instead.
 */
function keyAttributeInFilter(form: DynamoForm, schema: KeySchema): string | null {
  if (form.filterMode !== "builder") return null
  const used = new Set(conditionAttributes(form.conditions))
  if (used.has(schema.hash.name)) {
    return `${schema.hash.name} is the partition key; set it in the Key row`
  }
  if (schema.range && used.has(schema.range.name)) {
    return `${schema.range.name} is the sort key; set it in the Key row`
  }
  return null
}

export interface BuildRequestInput {
  table: string
  mode: DynamoMode
  form: DynamoForm
  /** Needed for query key types; scans work without it. */
  description: TableDescription | null
  /** Page size used when the limit field is empty; `DEFAULT_LIMIT` when omitted. */
  defaultLimit?: number
}

/** Validates the form and builds the first-page request (no start key). */
export function buildDynamoRequest(input: BuildRequestInput): Result<DynamoExportRequest> {
  const { table, mode, form, description, defaultLimit } = input
  if (mode === "scan") {
    const common = commonParts(form, defaultLimit)
    return common.ok ? ok({ scan: { table, ...common.value } }) : common
  }
  if (!description) return fail("Table details are still loading; try again in a moment")
  const schema = indexKeySchema(description, form.index)
  if (!schema) return fail(`Index ${form.index} doesn't exist on ${table}`)
  const keyFilter = keyAttributeInFilter(form, schema)
  if (keyFilter) return fail(keyFilter)
  const common = commonParts(form, defaultLimit)
  if (!common.ok) return common
  const hash = keyValueToWire(form.hash, schema.hash.type, `partition key ${schema.hash.name}`)
  if (!hash.ok) return hash
  const range = rangeCondition(form, schema)
  if (!range.ok) return range
  const query: QueryRequest = {
    table,
    ...common.value,
    hash: hash.value,
    ...(range.value ? { range: range.value } : {}),
    // The order toggle only shows for a sort key; without one there is nothing to order by.
    ...(form.scanForward || !schema.range ? {} : { scanForward: false }),
  }
  return ok({ query })
}

/** The same request continued from `startKey` (first page when null). */
export function withStartKey(
  request: DynamoExportRequest,
  startKey: Item | null,
): DynamoExportRequest {
  const extra = startKey ? { startKey } : {}
  if ("scan" in request) {
    const scan: ScanRequest = { ...request.scan, ...extra }
    return { scan }
  }
  const query: QueryRequest = { ...request.query, ...extra }
  return { query }
}

const PLACEHOLDER = /[#:][A-Za-z0-9_]+/g

/** The filter with its placeholders replaced by the names and values they stand for. */
function readableFilter(
  filter: string,
  names: Record<string, string> = {},
  values: Record<string, AttributeValue> = {},
): string {
  return filter.replace(PLACEHOLDER, (token) => {
    if (token.startsWith("#")) return names[token] ?? token
    const value = values[token]
    return value ? wireValueText(value) : token
  })
}

const RANGE_SYMBOL: Record<Exclude<RangeOp, "begins_with" | "between">, string> = {
  eq: "=",
  lt: "<",
  le: "<=",
  gt: ">",
  ge: ">=",
}

function rangeText(name: string, range: RangeCondition): string {
  if (range.op === "between") {
    return `${name} BETWEEN ${wireValueText(range.from)} AND ${wireValueText(range.to)}`
  }
  if (range.op === "begins_with") return `begins_with(${name}, ${wireValueText(range.value)})`
  return `${name} ${RANGE_SYMBOL[range.op]} ${wireValueText(range.value)}`
}

/**
 * One line saying what a request reads, for showing under the form, e.g.
 * `pk = "u1" AND begins_with(sk, "2025") · filter: status = "open" · limit 100`.
 * Key names come from `schema`; without it they read "partition key" / "sort key".
 */
export function describeDynamoRequest(
  request: DynamoExportRequest,
  schema: KeySchema | null,
): string {
  const parts: string[] = []
  const common = "scan" in request ? request.scan : request.query
  if (common.index) parts.push(`index ${common.index}`)
  if ("scan" in request) {
    parts.push("every item")
  } else {
    const { hash, range } = request.query
    const hashText = `${schema?.hash.name ?? "partition key"} = ${wireValueText(hash)}`
    const sortName = schema?.range?.name ?? "sort key"
    parts.push(range ? `${hashText} AND ${rangeText(sortName, range)}` : hashText)
    if (request.query.scanForward === false) parts.push(`${sortName} descending`)
  }
  if (common.filter) {
    parts.push(`filter: ${readableFilter(common.filter, common.names, common.values)}`)
  }
  if (common.limit !== undefined) parts.push(`limit ${common.limit}`)
  return parts.join(" · ")
}
