import { ArrowDown, ArrowUp, Play, Plus, X } from "lucide-react"
import { useId, type ReactNode } from "react"
import { SegmentedControl } from "../../components/ui"
import type { KeyAttribute, KeyType, TableDescription } from "../../lib/dynamo"
import {
  addCondition,
  advancedPrefillNote,
  FILTER_OPS,
  FILTER_VALUE_TYPES,
  filterOpsFor,
  opTakesValue,
  removeCondition,
  switchFilterMode,
  updateCondition,
  type FilterCondition,
  type FilterMode,
  type FilterOp,
  type FilterValueType,
} from "../../lib/dynamoFilter"
import {
  buildDynamoRequest,
  describeDynamoRequest,
  edgeSpaceWarning,
  indexKeySchema,
  RANGE_OPS,
  type DynamoMode,
  type RangeOp,
} from "../../lib/dynamoRequest"
import type { DynamoTab } from "../../lib/dynamoTabs"
import { formatShortcut } from "../../lib/shortcuts"
import { useSettingsStore } from "../../state/settingsStore"
import { APP_SHORTCUTS } from "../query/appShortcuts"
import { patchForm, runDynamo, setDynamoMode } from "./actions"

const MODE_OPTIONS = [
  { value: "scan", label: "Scan" },
  { value: "query", label: "Query" },
] as const

const FILTER_MODE_OPTIONS = [
  { value: "builder", label: "Conditions" },
  { value: "advanced", label: "Advanced" },
] as const

type SortOrder = "asc" | "desc"

const ORDER_OPTIONS = [
  {
    value: "asc",
    label: (
      <>
        <ArrowUp size={11} strokeWidth={2.2} />
        Asc
      </>
    ),
  },
  {
    value: "desc",
    label: (
      <>
        <ArrowDown size={11} strokeWidth={2.2} />
        Desc
      </>
    ),
  },
] as const

const PLACEHOLDER: Record<KeyType, string> = { S: "text", N: "number", B: "base64" }
const VALUE_PLACEHOLDER: Record<FilterValueType, string> = { S: "text", N: "number", BOOL: "" }

type FormPatch = Parameters<typeof patchForm>[1]

function Field({ label, children, grow }: { label: string; children: ReactNode; grow?: boolean }) {
  return (
    <label className="dyn-field" data-grow={grow || undefined}>
      <span className="dyn-field__label">{label}</span>
      {children}
    </label>
  )
}

/** A labelled line of the form: Key, Filter, Request. */
function Section({ label, children }: { label: string; children: ReactNode }) {
  const labelId = useId()
  return (
    <div className="dyn-section" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="dyn-section__label">
        {label}
      </span>
      <div className="dyn-section__body">{children}</div>
    </div>
  )
}

interface ValueInputProps {
  value: string
  label: string
  placeholder?: string
  /** Key or value type; string values warn about leading or trailing spaces. */
  type: KeyType | FilterValueType
  disabled?: boolean
  onChange: (value: string) => void
}

function ValueInput({ value, label, placeholder, type, disabled, onChange }: ValueInputProps) {
  const warningId = useId()
  const warning = disabled ? null : edgeSpaceWarning(value, type)
  return (
    <>
      <input
        className="dyn-input mono"
        aria-label={label}
        aria-describedby={warning ? warningId : undefined}
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        data-warn={warning ? true : undefined}
        title={warning ?? undefined}
        onChange={(event) => onChange(event.target.value)}
        spellCheck={false}
        autoComplete="off"
      />
      {warning && (
        <span id={warningId} className="dyn-visually-hidden">
          {warning}
        </span>
      )}
    </>
  )
}

interface KeyInputProps {
  attr: KeyAttribute
  value: string
  label?: string
  disabled?: boolean
  placeholder?: string
  onChange: (value: string) => void
}

function KeyInput({ attr, label, placeholder, ...rest }: KeyInputProps) {
  return (
    <ValueInput
      {...rest}
      type={attr.type}
      label={label ?? `${attr.name} (${attr.type})`}
      placeholder={placeholder ?? PLACEHOLDER[attr.type]}
    />
  )
}

function KeyConditions({ tab, description }: { tab: DynamoTab; description: TableDescription }) {
  const schema = indexKeySchema(description, tab.form.index)
  if (!schema) return null
  const { form } = tab
  const range = schema.range
  const set = (patch: FormPatch) => patchForm(tab.id, patch)
  const anyRange = form.rangeOp === ""
  return (
    <>
      <span className="dyn-key">
        <span className="dyn-key__name mono">{schema.hash.name}</span>
        <span className="dyn-key__op">=</span>
        <KeyInput attr={schema.hash} value={form.hash} onChange={(hash) => set({ hash })} />
      </span>
      {range && (
        <>
          <span className="dyn-key__and">AND</span>
          <span className="dyn-key">
            <span className="dyn-key__name mono">{range.name}</span>
            <select
              className="dyn-select"
              aria-label={`${range.name} condition`}
              value={form.rangeOp}
              onChange={(event) => set({ rangeOp: event.target.value as RangeOp | "" })}
            >
              <option value="">no condition</option>
              {RANGE_OPS.filter((o) => o.op !== "begins_with" || range.type !== "N").map((o) => (
                <option key={o.op} value={o.op}>
                  {o.label}
                </option>
              ))}
            </select>
            <KeyInput
              attr={range}
              value={anyRange ? "" : form.rangeValue}
              disabled={anyRange}
              placeholder={anyRange ? "all sort keys" : undefined}
              onChange={(rangeValue) => set({ rangeValue })}
            />
            {form.rangeOp === "between" && (
              <>
                <span className="dyn-key__and">and</span>
                <KeyInput
                  attr={range}
                  label={`${range.name} upper bound`}
                  value={form.rangeTo}
                  onChange={(rangeTo) => set({ rangeTo })}
                />
              </>
            )}
          </span>
          <span className="dyn-compact" title={`Order of the results by ${range.name}`}>
            <SegmentedControl<SortOrder>
              label={`${range.name} order`}
              value={form.scanForward ? "asc" : "desc"}
              options={ORDER_OPTIONS}
              onChange={(order) => set({ scanForward: order === "asc" })}
            />
          </span>
        </>
      )}
    </>
  )
}

interface ConditionRowProps {
  condition: FilterCondition
  index: number
  onChange: (patch: Partial<FilterCondition>) => void
  onRemove: () => void
}

function ConditionRow({ condition, index, onChange, onRemove }: ConditionRowProps) {
  const n = index + 1
  const ops = filterOpsFor(condition.valueType)
  return (
    <div className="dyn-condition">
      <span className="dyn-condition__join">{index > 0 ? "AND" : ""}</span>
      <input
        className="dyn-input mono"
        aria-label={`Condition ${n} attribute`}
        placeholder="attribute"
        value={condition.attribute}
        onChange={(event) => onChange({ attribute: event.target.value })}
        spellCheck={false}
        autoComplete="off"
      />
      <select
        className="dyn-select"
        aria-label={`Condition ${n} operator`}
        value={condition.op}
        onChange={(event) => onChange({ op: event.target.value as FilterOp })}
      >
        {FILTER_OPS.filter((o) => ops.includes(o.op)).map((o) => (
          <option key={o.op} value={o.op}>
            {o.label}
          </option>
        ))}
      </select>
      {opTakesValue(condition.op) && (
        <>
          <select
            className="dyn-select"
            aria-label={`Condition ${n} value type`}
            value={condition.valueType}
            onChange={(event) => onChange({ valueType: event.target.value as FilterValueType })}
          >
            {FILTER_VALUE_TYPES.map((t) => (
              <option key={t.type} value={t.type}>
                {t.label}
              </option>
            ))}
          </select>
          {condition.valueType === "BOOL" ? (
            <select
              className="dyn-select"
              aria-label={`Condition ${n} value`}
              value={condition.value}
              onChange={(event) => onChange({ value: event.target.value })}
            >
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          ) : (
            <ValueInput
              type={condition.valueType}
              label={`Condition ${n} value`}
              placeholder={VALUE_PLACEHOLDER[condition.valueType]}
              value={condition.value}
              onChange={(value) => onChange({ value })}
            />
          )}
          {condition.op === "between" && (
            <>
              <span className="dyn-key__and">and</span>
              <ValueInput
                type={condition.valueType}
                label={`Condition ${n} upper bound`}
                placeholder={VALUE_PLACEHOLDER[condition.valueType]}
                value={condition.valueTo}
                onChange={(valueTo) => onChange({ valueTo })}
              />
            </>
          )}
        </>
      )}
      <button
        type="button"
        className="ui-icon-button"
        aria-label={`Remove condition ${n}`}
        title="Remove condition"
        onClick={onRemove}
      >
        <X size={13} strokeWidth={2} />
      </button>
    </div>
  )
}

function FilterBuilder({ tab }: { tab: DynamoTab }) {
  const { conditions } = tab.form
  const set = (next: FilterCondition[]) => patchForm(tab.id, { conditions: next })
  return (
    <div className="dyn-conditions">
      {conditions.map((condition, index) => (
        <ConditionRow
          // Rows have no identity of their own; they are only added at the end or removed.
          key={index}
          condition={condition}
          index={index}
          onChange={(patch) => set(updateCondition(conditions, index, patch))}
          onRemove={() => set(removeCondition(conditions, index))}
        />
      ))}
      <button
        type="button"
        className="q-button q-button--ghost dyn-conditions__add"
        onClick={() => set(addCondition(conditions))}
      >
        <Plus size={12} strokeWidth={2.2} />
        {conditions.length === 0 ? "Add condition" : "Add AND condition"}
      </button>
    </div>
  )
}

function FilterExpression({ tab }: { tab: DynamoTab }) {
  const { form } = tab
  const set = (patch: FormPatch) => patchForm(tab.id, patch)
  const note = advancedPrefillNote(form)
  return (
    <>
      {note && <span className="dyn-form__muted dyn-filter__note">{note}</span>}
      <div className="dyn-form__row dyn-form__row--expr">
        <Field label="Expression" grow>
          <input
            className="dyn-input mono"
            placeholder="#s = :s AND attribute_exists(email)"
            value={form.filter}
            onChange={(event) => set({ filter: event.target.value })}
            spellCheck={false}
            autoComplete="off"
          />
        </Field>
        <Field label="Names">
          <textarea
            className="dyn-input dyn-textarea mono"
            rows={2}
            placeholder="#s = status"
            value={form.names}
            onChange={(event) => set({ names: event.target.value })}
            spellCheck={false}
          />
        </Field>
        <Field label="Values">
          <textarea
            className="dyn-input dyn-textarea mono"
            rows={2}
            placeholder={':s = "open"'}
            value={form.values}
            onChange={(event) => set({ values: event.target.value })}
            spellCheck={false}
          />
        </Field>
      </div>
    </>
  )
}

function FilterSection({ tab }: { tab: DynamoTab }) {
  const { form } = tab
  return (
    <Section label="Filter">
      <div className="dyn-filter__head">
        <span className="dyn-compact">
          <SegmentedControl<FilterMode>
            label="Filter input"
            value={form.filterMode}
            options={FILTER_MODE_OPTIONS}
            onChange={(mode) => patchForm(tab.id, switchFilterMode(form, mode))}
          />
        </span>
        <span className="dyn-form__muted">
          Optional. Applied after items are read, so a page can come back short or empty.
        </span>
      </div>
      {form.filterMode === "builder" ? <FilterBuilder tab={tab} /> : <FilterExpression tab={tab} />}
    </Section>
  )
}

interface QueryFormProps {
  tab: DynamoTab
  description: TableDescription | null
}

/** What Run would send, in words; the validation error while the form isn't complete. */
function RequestPreview({ tab, description }: QueryFormProps) {
  const pageSize = useSettingsStore((s) => s.settings.dynamo.pageSize)
  if (!tab.table) return null
  const built = buildDynamoRequest({
    table: tab.table,
    mode: tab.mode,
    form: tab.form,
    description,
    defaultLimit: pageSize,
  })
  const schema = description ? indexKeySchema(description, tab.form.index) : null
  const text = built.ok ? describeDynamoRequest(built.value, schema) : built.error
  return (
    <Section label="Request">
      <span className="dyn-preview mono" data-invalid={!built.ok || undefined} title={text}>
        {text}
      </span>
    </Section>
  )
}

/** Scan / Query request form. Enter in any field or Mod+Enter runs it. */
export function QueryForm({ tab, description }: QueryFormProps) {
  const { form } = tab
  const set = (patch: FormPatch) => patchForm(tab.id, patch)
  const indexes = description?.indexes ?? []

  return (
    <form
      className="dyn-form"
      aria-label="Request"
      onSubmit={(event) => {
        event.preventDefault()
        void runDynamo(tab.id, "first")
      }}
    >
      <div className="dyn-form__row">
        <div className="dyn-compact">
          <SegmentedControl<DynamoMode>
            label="Request type"
            value={tab.mode}
            options={MODE_OPTIONS}
            onChange={(mode) => setDynamoMode(tab.id, mode)}
          />
        </div>
        <Field label="Index">
          <select
            className="dyn-select"
            value={form.index}
            onChange={(event) => set({ index: event.target.value, rangeOp: "" })}
          >
            <option value="">Table</option>
            {indexes.map((index) => (
              <option key={index.name} value={index.name}>
                {index.name} · {index.kind.toUpperCase()}
              </option>
            ))}
          </select>
        </Field>
        <span className="dyn-form__spacer" />
        <Field label="Limit">
          <input
            className="dyn-input dyn-input--narrow mono"
            inputMode="numeric"
            title="Items read per page, counted before the filter"
            value={form.limit}
            onChange={(event) => set({ limit: event.target.value })}
          />
        </Field>
        <button type="submit" className="q-button q-button--primary" disabled={tab.running}>
          <Play size={12} strokeWidth={2.4} />
          Run
          <kbd className="q-kbd">{formatShortcut(APP_SHORTCUTS.runStatement)}</kbd>
        </button>
      </div>
      <Section label="Key">
        {tab.mode === "scan" ? (
          <span className="dyn-form__muted">
            Scan reads every item. Switch to Query to match the partition and sort key.
          </span>
        ) : description ? (
          <KeyConditions tab={tab} description={description} />
        ) : (
          <span className="dyn-form__muted">Loading keys…</span>
        )}
      </Section>
      <FilterSection tab={tab} />
      <RequestPreview tab={tab} description={description} />
      <div className="run-line" data-running={tab.running || undefined} aria-hidden="true" />
    </form>
  )
}
