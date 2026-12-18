import type { AttributeValue, Page } from "./dynamo"
import { attributeTag, canonicalDecimal, wireToPlain, type Result } from "./dynamoJson"
import type { DynamoForm } from "./dynamoRequest"

/** Comparison of one filter condition. `exists` / `not_exists` take no value. */
export type FilterOp =
  | "eq"
  | "ne"
  | "lt"
  | "le"
  | "gt"
  | "ge"
  | "begins_with"
  | "contains"
  | "between"
  | "exists"
  | "not_exists"

/** Type the condition's value is sent as. */
export type FilterValueType = "S" | "N" | "BOOL"

/** One row of the filter builder. Rows are joined with AND. */
export interface FilterCondition {
  /** Top-level attribute name, taken literally (a dot is part of the name, not a path). */
  attribute: string
  op: FilterOp
  valueType: FilterValueType
  value: string
  /** Upper bound for `between`. */
  valueTo: string
}

/** Builder rows, or the raw Filter / Names / Values text. */
export type FilterMode = "builder" | "advanced"

export const EMPTY_CONDITION: FilterCondition = {
  attribute: "",
  op: "eq",
  valueType: "S",
  value: "",
  valueTo: "",
}

export const FILTER_OPS: readonly { op: FilterOp; label: string }[] = [
  { op: "eq", label: "=" },
  { op: "ne", label: "≠" },
  { op: "lt", label: "<" },
  { op: "le", label: "≤" },
  { op: "gt", label: ">" },
  { op: "ge", label: "≥" },
  { op: "begins_with", label: "begins with" },
  { op: "contains", label: "contains" },
  { op: "between", label: "between" },
  { op: "exists", label: "exists" },
  { op: "not_exists", label: "doesn't exist" },
]

export const FILTER_VALUE_TYPES: readonly { type: FilterValueType; label: string }[] = [
  { type: "S", label: "string" },
  { type: "N", label: "number" },
  { type: "BOOL", label: "boolean" },
]

const OPS_BY_TYPE: Record<FilterValueType, readonly FilterOp[]> = {
  S: FILTER_OPS.map((o) => o.op),
  N: FILTER_OPS.map((o) => o.op).filter((op) => op !== "begins_with"),
  BOOL: ["eq", "ne", "exists", "not_exists"],
}

/** Operators that make sense for a value of `type`. */
export function filterOpsFor(type: FilterValueType): readonly FilterOp[] {
  return OPS_BY_TYPE[type]
}

/** True when the operator compares against a typed value. */
export function opTakesValue(op: FilterOp): boolean {
  return op !== "exists" && op !== "not_exists"
}

/**
 * Prefix of the placeholders the builder generates (`#f0`, `:f0` ...). The backend adds its own
 * key placeholders starting with `dbk` and lengthens that prefix if a user placeholder starts
 * with it, so `f` never collides with them.
 */
export const FILTER_PLACEHOLDER_PREFIX = "f"

/** The builder's output, in the same shape as the raw Filter / Names / Values fields. */
export interface FilterParts {
  /** Empty when no condition is in use. */
  filter: string
  names: Record<string, string>
  values: Record<string, AttributeValue>
}

const ok = <T>(value: T): Result<T> => ({ ok: true, value })
const fail = <T>(error: string): Result<T> => ({ ok: false, error })

/** `+5`, `.5` or `5.` as a JSON-style literal (`5`, `0.5`, `5`), so the text round-trips. */
function numberLiteral(text: string): string {
  return text
    .replace(/^\+/, "")
    .replace(/^(-?)\./, "$10.")
    .replace(/\.(?=[eE]|$)/, "")
}

function conditionValue(
  text: string,
  type: FilterValueType,
  label: string,
): Result<AttributeValue> {
  if (type === "S") return text === "" ? fail(`${label}: enter a value`) : ok({ S: text })
  const trimmed = text.trim()
  if (trimmed === "") return fail(`${label}: enter a value`)
  if (type === "N") {
    return canonicalDecimal(trimmed) === null
      ? fail(`${label}: "${trimmed}" isn't a number`)
      : ok({ N: numberLiteral(trimmed) })
  }
  if (trimmed === "true" || trimmed === "false") return ok({ BOOL: trimmed === "true" })
  return fail(`${label}: choose true or false`)
}

/**
 * True for a row with no attribute and nothing typed in the fields it shows: the value only when
 * the operator takes one (a boolean's default `true` doesn't count), the upper bound only for
 * `between`. Such rows are left out; one with a value but no attribute fails.
 */
export function isBlankCondition(condition: FilterCondition): boolean {
  if (condition.attribute.trim() !== "") return false
  if (!opTakesValue(condition.op)) return true
  const typed = condition.valueType === "BOOL" ? condition.value !== "true" : condition.value !== ""
  const typedTo = condition.op === "between" && condition.valueTo !== ""
  return !typed && !typedTo
}

/** Trimmed attribute names of the rows in use. */
export function conditionAttributes(conditions: readonly FilterCondition[]): string[] {
  return conditions.filter((c) => !isBlankCondition(c)).map((c) => c.attribute.trim())
}

const COMPARISON: Partial<Record<FilterOp, string>> = {
  eq: "=",
  ne: "<>",
  lt: "<",
  le: "<=",
  gt: ">",
  ge: ">=",
}

/**
 * Builds a filter expression from the builder rows, joined with AND. Attribute names get one
 * `#fN` placeholder each (reused when an attribute appears twice) and every value its own `:fN`.
 * Blank rows are skipped; errors name the row (1-based) and its attribute.
 */
export function buildFilter(conditions: readonly FilterCondition[]): Result<FilterParts> {
  const clauses: string[] = []
  const names: Record<string, string> = {}
  const nameFor = new Map<string, string>()
  const values: Record<string, AttributeValue> = {}
  let valueCount = 0
  const addValue = (value: AttributeValue) => {
    const key = `:${FILTER_PLACEHOLDER_PREFIX}${valueCount}`
    valueCount += 1
    values[key] = value
    return key
  }

  for (let i = 0; i < conditions.length; i += 1) {
    const condition = conditions[i]
    if (isBlankCondition(condition)) continue
    const attribute = condition.attribute.trim()
    const row = `Filter condition ${i + 1}`
    if (attribute === "") return fail(`${row}: enter an attribute name`)
    const label = `${row} (${attribute})`
    const { op, valueType } = condition
    if (!filterOpsFor(valueType).includes(op)) {
      const opLabel = FILTER_OPS.find((o) => o.op === op)?.label ?? op
      const typeLabel = FILTER_VALUE_TYPES.find((t) => t.type === valueType)?.label ?? valueType
      return fail(`${label}: ${opLabel} doesn't work with ${typeLabel} values`)
    }
    let name = nameFor.get(attribute)
    if (!name) {
      name = `#${FILTER_PLACEHOLDER_PREFIX}${nameFor.size}`
      nameFor.set(attribute, name)
      names[name] = attribute
    }
    if (op === "exists" || op === "not_exists") {
      clauses.push(`attribute_${op}(${name})`)
      continue
    }
    const value = conditionValue(condition.value, valueType, label)
    if (!value.ok) return value
    if (op === "between") {
      const to = conditionValue(condition.valueTo, valueType, `${label} upper bound`)
      if (!to.ok) return to
      const low = addValue(value.value)
      const high = addValue(to.value)
      clauses.push(`${name} BETWEEN ${low} AND ${high}`)
      continue
    }
    const placeholder = addValue(value.value)
    const comparison = COMPARISON[op]
    clauses.push(
      comparison ? `${name} ${comparison} ${placeholder}` : `${op}(${name}, ${placeholder})`,
    )
  }
  return ok({ filter: clauses.join(" AND "), names, values })
}

/** A wire value as JSON-like text: strings quoted, numbers bare. Used for previews and Values. */
export function wireValueText(value: AttributeValue): string {
  switch (attributeTag(value)) {
    case "S":
      return JSON.stringify(String(value.S))
    case "N":
      return String(value.N)
    case "B":
      return `base64 ${JSON.stringify(String(value.B))}`
    default:
      return JSON.stringify(wireToPlain(value))
  }
}

/** The builder's output as the text of the advanced Filter / Names / Values fields. */
export function filterPartsText(
  parts: FilterParts,
): Pick<DynamoForm, "filter" | "names" | "values"> {
  const names = Object.entries(parts.names).map(([key, name]) => `${key} = ${name}`)
  const values = Object.entries(parts.values).map(([key, v]) => `${key} = ${wireValueText(v)}`)
  return { filter: parts.filter, names: names.join("\n"), values: values.join("\n") }
}

/**
 * The form change for switching filter mode. Both sides keep their data; going to advanced with
 * the advanced fields still empty fills them from the builder, when the builder is valid.
 */
export function switchFilterMode(form: DynamoForm, mode: FilterMode): Partial<DynamoForm> {
  if (mode === form.filterMode) return {}
  if (mode === "builder") return { filterMode: mode }
  const empty = [form.filter, form.names, form.values].every((text) => text.trim() === "")
  const built = buildFilter(form.conditions)
  if (!empty || !built.ok || built.value.filter === "") return { filterMode: mode }
  return { filterMode: mode, ...filterPartsText(built.value) }
}

/**
 * Why the advanced fields are still empty after switching from the builder: the builder's error,
 * shown while the advanced fields stay empty. Null when there is nothing to explain.
 */
export function advancedPrefillNote(form: DynamoForm): string | null {
  if (form.filterMode !== "advanced") return null
  if ([form.filter, form.names, form.values].some((text) => text.trim() !== "")) return null
  const built = buildFilter(form.conditions)
  return built.ok ? null : `The conditions couldn't be copied here: ${built.error}`
}

/** Replaces one builder row, keeping the operator and value valid for the row's value type. */
export function updateCondition(
  conditions: readonly FilterCondition[],
  index: number,
  patch: Partial<FilterCondition>,
): FilterCondition[] {
  return conditions.map((condition, i) => {
    if (i !== index) return condition
    const next = { ...condition, ...patch }
    const op = filterOpsFor(next.valueType).includes(next.op) ? next.op : "eq"
    const wasBool = condition.valueType === "BOOL"
    const isBool = next.valueType === "BOOL"
    if (wasBool === isBool) return { ...next, op }
    // A boolean row picks true or false; other types start from an empty value again.
    return { ...next, op, value: isBool ? "true" : "", valueTo: "" }
  })
}

export function addCondition(conditions: readonly FilterCondition[]): FilterCondition[] {
  return [...conditions, EMPTY_CONDITION]
}

export function removeCondition(
  conditions: readonly FilterCondition[],
  index: number,
): FilterCondition[] {
  return conditions.filter((_, i) => i !== index)
}

/**
 * Explains a page the filter thinned out while more remains to read: DynamoDB applies the
 * filter after reading `Limit` items, so a page can be short, or empty, with matches still ahead.
 */
export function filteredPageNote(page: Page): string | null {
  if (!page.lastKey || page.count >= page.scannedCount) return null
  return `${page.count.toLocaleString()} of ${page.scannedCount.toLocaleString()} read matched the filter; more may be on the next page`
}
