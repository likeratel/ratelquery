import type { AttributeValue, Item, KeySchema } from "./dynamo"
import { itemEdit, withPendingValues, type DynamoEdits } from "./dynamoEdits"
import { attributeTag, canonicalDecimal } from "./dynamoJson"

/**
 * The items at `indexes` (in that order) as the grid shows them, pending inline edits applied.
 * Indexes past the page are skipped.
 */
export function shownItems(
  items: readonly Item[],
  indexes: readonly number[],
  edits: DynamoEdits,
  schema: KeySchema | null,
): Item[] {
  return indexes.flatMap((index) => {
    const item = items[index]
    return item ? [withPendingValues(item, itemEdit(edits, item, schema))] : []
  })
}

/**
 * Clipboard text for whole DynamoDB items as plain JSON (`{ "pk": "a", "n": 1 }`), shaped like
 * the item editor's plain mode. One item copies as one object and several as an array, in the
 * order given. Unlike `itemToPlain`, numbers keep every digit: a DynamoDB number is written as a
 * JSON number literal, so 38 significant digits survive a paste elsewhere (plain mode itself
 * refuses numbers a JS number can't hold exactly; wire mode takes them). Sets become arrays and
 * binary stays base64 text, so pasted back they become lists and strings.
 */
export function itemsJsonText(items: readonly Item[]): string {
  if (items.length === 1) return objectText(items[0], "")
  return arrayText(
    items.map((item) => (indent: string) => objectText(item, indent)),
    "",
  )
}

/** Menu label of the JSON copy: one item is an object, several an array. */
export function itemsJsonLabel(count: number): string {
  return count === 1 ? "Copy item as JSON" : `Copy ${count.toLocaleString()} items as JSON array`
}

const INDENT = "  "
/** A JSON number literal; anything else a DynamoDB number might hold is written as a string. */
const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/

type Writer = (indent: string) => string

/**
 * A number as a JSON literal of the same value. Typed forms JSON doesn't allow (`.5`, `+5`,
 * `007`, as a pending edit can hold) are written in canonical form (`5e-1`, `5`, `7`); text that
 * isn't a decimal at all stays a string.
 */
function numberText(text: string): string {
  if (JSON_NUMBER.test(text)) return text
  const canonical = canonicalDecimal(text)
  if (canonical === null) return JSON.stringify(text)
  return canonical.endsWith("e0") ? canonical.slice(0, -2) : canonical
}

function arrayText(values: readonly Writer[], indent: string): string {
  if (values.length === 0) return "[]"
  const inner = indent + INDENT
  return `[\n${values.map((write) => inner + write(inner)).join(",\n")}\n${indent}]`
}

function objectText(item: Readonly<Record<string, AttributeValue>>, indent: string): string {
  const entries = Object.entries(item)
  if (entries.length === 0) return "{}"
  const inner = indent + INDENT
  const lines = entries.map(
    ([name, value]) => `${inner}${JSON.stringify(name)}: ${valueText(value, inner)}`,
  )
  return `{\n${lines.join(",\n")}\n${indent}}`
}

function valueText(value: AttributeValue, indent: string): string {
  const tag = attributeTag(value)
  const inner: unknown = tag ? value[tag] : undefined
  const list = Array.isArray(inner) ? inner : []
  switch (tag) {
    case "S":
    case "B":
      return JSON.stringify(String(inner))
    case "N":
      return numberText(String(inner))
    case "BOOL":
      return inner ? "true" : "false"
    case "NULL":
      return "null"
    case "M":
      return typeof inner === "object" && inner !== null && !Array.isArray(inner)
        ? objectText(inner as Record<string, AttributeValue>, indent)
        : "{}"
    case "L":
      return arrayText(
        list.map((v) => (at: string) => valueText(v as AttributeValue, at)),
        indent,
      )
    case "SS":
    case "BS":
      return arrayText(
        list.map((v) => () => JSON.stringify(String(v))),
        indent,
      )
    case "NS":
      return arrayText(
        list.map((v) => () => numberText(String(v))),
        indent,
      )
    case null:
      return JSON.stringify(value, null, INDENT).replace(/\n/g, `\n${indent}`)
  }
}
