import { Handle, Position } from '@xyflow/react'
import { type ReactNode, useId } from 'react'
import {
  formatUDim2,
  formatVector2,
  parseUDim2,
  parseVector2,
} from '../../lib/robloxText.ts'
import { EASING_DIRECTION, EASING_STYLE, enumNames } from '../../model/enums.ts'
import {
  COMPARE_OPERATORS,
  type CompareOperator,
  type GraphNode,
  type NodeSettings,
  type Pins,
  type SetMode,
  setModeOf,
  settingsOf,
  remotesUsed,
  usesProperty,
  usesRemote,
  type ValueType,
  valueOfType,
  type VariableId,
} from '../../model/graph.ts'
import {
  LOGIC_PROPERTIES,
  type LogicPropertyName,
  type LogicValue,
  propertiesFor,
  startingValue,
} from '../../model/logicProperties.ts'
import type { ClassName, Color3, UDim2, Vector2 } from '../../model/types.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { CheckBoxInput } from '../ui/Checkbox.tsx'
import {
  ColorField,
  NumberField,
  SelectField,
  TextField,
  TextValueField,
  ToggleField,
} from '../panels/fields.tsx'

// A graph node's settings, inside the node, under its element: the text
// for "Set text", the property and value for "Set property", those plus
// time and easing for "Tween", the seconds for "Wait". The boxes are the
// Properties panel's own (panels/fields.tsx), so values are typed the same
// way ("{0.5, 0}, {0.5, 0}" for a UDim2). Each edit is one undo step.
//
// `nodrag`: pressing in a box doesn't move the node. `nowheel`: scrolling
// over it doesn't zoom the graph.
export function NodeSettingsFields({
  node,
  className,
  pins,
  wired,
}: {
  node: GraphNode
  className: ClassName | null // its element's class, if it has one
  pins: Pins
  wired: Record<string, string> // inputs with a wire in, and what it brings
}) {
  const s = settingsOf(node)
  const graph = useDocumentStore((state) => state.document.logic)
  const variables = graph?.variables ?? {}
  // An input's box, or, when a wire brings its value in, what it brings.
  const input = (pin: string, box: ReactNode) =>
    wired[pin] !== undefined ? <WiredValue label={wired[pin]} /> : box
  const inputType = (pin: string) =>
    pins.inputs.find((i) => i.pin === pin)?.type
  const update = (settings: NodeSettings) =>
    useDocumentStore.getState().updateGraphNodeSettings(node.id, settings)

  const rows: ReactNode[] = []
  if (node.kind === 'SetText') {
    rows.push(
      <Field key="text" label="Text">
        <TextField
          label="Text"
          value={s.text}
          onChange={(text) => update({ text })}
        />
      </Field>,
    )
  }

  if (usesProperty(node.kind)) {
    const tween = node.kind === 'Tween'
    const use =
      node.kind === 'Tween'
        ? 'tween'
        : node.kind === 'GetProperty'
          ? 'read'
          : 'set'
    rows.push(
      <Field key="property" label="Property">
        <PropertySelect
          value={s.property}
          options={propertiesFor(className, use)}
          onChange={(property) =>
            useDocumentStore.getState().setGraphNodeProperty(node.id, property)
          }
        />
      </Field>,
    )
    // Get property reads its value from the element; the others set one.
    if (s.property && node.kind !== 'GetProperty') {
      rows.push(
        <Field key="value" label={tween ? 'To' : 'Value'}>
          <LogicValueField
            name={s.property}
            value={s.value ?? startingValue(s.property, null)}
            onChange={(value) => update({ value })}
          />
        </Field>,
      )
    }
  }

  if (node.kind === 'Tween' || node.kind === 'Wait') {
    rows.push(
      <Field key="seconds" label="Time">
        <NumberField
          label="Seconds"
          min={0}
          value={s.seconds}
          onChange={(seconds) => update({ seconds })}
        />
        <span className="text-note text-muted">s</span>
      </Field>,
    )
  }

  if (node.kind === 'Tween') {
    rows.push(
      <Field key="easing" label="Easing">
        <SelectField
          label="Easing style"
          value={s.easingStyle}
          options={enumNames(EASING_STYLE)}
          onChange={(easingStyle) => update({ easingStyle })}
        />
        <SelectField
          label="Easing direction"
          value={s.easingDirection}
          options={enumNames(EASING_DIRECTION)}
          onChange={(easingDirection) => update({ easingDirection })}
        />
      </Field>,
      <label
        key="wait"
        className="flex min-h-6 cursor-pointer items-center gap-2 px-2.5 text-note text-muted"
      >
        <CheckBoxInput
          checked={s.waitToFinish}
          onChange={(waitToFinish) => update({ waitToFinish })}
          size={14}
        />
        Wait until it ends before the next action
      </label>,
    )
  }

  if (node.kind === 'PlayAnimation') {
    rows.push(
      <Field key="animation" label="Plays">
        <AnimationSelect
          value={s.animation}
          onChange={(animation) => update({ animation })}
        />
      </Field>,
    )
  }

  if (usesRemote(node.kind)) {
    rows.push(
      <Field key="remote" label="Remote">
        <RemoteNameField
          value={s.remote}
          suggestions={remotesUsed(graph)}
          onChange={(remote) => update({ remote })}
        />
      </Field>,
    )
    if (node.kind === 'FireServer') {
      rows.push(
        <p key="trust" className="px-2.5 text-note text-pretty text-muted">
          Players can fire it themselves: the server script should check every
          request.
        </p>,
      )
    }
  }

  if (node.kind === 'Branch') {
    rows.push(
      <Field
        key="condition"
        label="If"
        input={inputType('condition')}
        pin="condition"
      >
        {input(
          'condition',
          <span className="truncate text-note text-muted">
            Wire a true/false in
          </span>,
        )}
      </Field>,
      <Field key="true" label="" output="true">
        <span className="flex-1 text-right text-note text-ink">True</span>
      </Field>,
      <Field key="false" label="" output="false">
        <span className="flex-1 text-right text-note text-ink">False</span>
      </Field>,
    )
  }

  if (node.kind === 'Compare') {
    const side = (pin: 'a' | 'b') => (
      <Field
        key={pin}
        label={pin.toUpperCase()}
        input={inputType(pin)}
        pin={pin}
      >
        {input(
          pin,
          <NumberField
            label={`Compare ${pin.toUpperCase()}`}
            value={s[pin]}
            onChange={(n) => update({ [pin]: n })}
          />,
        )}
      </Field>
    )
    rows.push(
      side('a'),
      <Field key="operator" label="Is">
        <SelectField<CompareOperator>
          label="Comparison"
          value={s.operator}
          options={COMPARE_OPERATORS}
          labels={OPERATOR_LABELS}
          onChange={(operator) => update({ operator })}
        />
      </Field>,
      side('b'),
    )
  }

  if (node.kind === 'GetVariable' || node.kind === 'SetVariable') {
    rows.push(
      <Field key="variable" label="Variable">
        <VariableSelect
          value={s.variable}
          variables={Object.values(variables)}
          onChange={(variable) => update({ variable })}
        />
      </Field>,
    )
  }

  if (node.kind === 'SetVariable' && graph) {
    const variable = s.variable ? variables[s.variable] : undefined
    if (variable) {
      const mode = setModeOf(graph, node)
      rows.push(
        <Field key="mode" label="Mode">
          <SelectField<SetMode>
            label="How"
            value={mode}
            options={
              variable.type === 'number' ? ['set', 'change'] : ['set', 'toggle']
            }
            labels={MODE_LABELS}
            onChange={(next) => update({ mode: next })}
          />
        </Field>,
      )
      if (mode !== 'toggle') {
        rows.push(
          <Field
            key="value"
            label={mode === 'change' ? 'Amount' : 'Value'}
            input={inputType('value')}
            pin="value"
          >
            {input(
              'value',
              <ConstantField
                type={variable.type}
                value={valueOfType(variable.type, s.value)}
                onChange={(value) => update({ value })}
              />,
            )}
          </Field>,
        )
      }
    }
  }

  if (rows.length === 0) return null
  return (
    <div className="nodrag nowheel flex cursor-default flex-col gap-1 border-t border-line py-1.5">
      {rows}
    </div>
  )
}

// One labelled line: a short name on the left, the box(es) on the right.
// `input`: a value pin of that type on its left edge, named `pin`.
// `output`: a flow pin of that name on its right edge (a Branch's ways).
function Field({
  label,
  input,
  pin,
  output,
  children,
}: {
  label: string
  input?: ValueType
  pin?: string
  output?: string
  children: ReactNode
}) {
  return (
    <div className="relative grid min-h-6 grid-cols-[3.25rem_minmax(0,1fr)] items-center gap-2 px-2.5">
      <span className="truncate text-note text-muted">{label}</span>
      <div className="flex min-w-0 items-center gap-1">{children}</div>
      {input && pin && (
        <Handle
          type="target"
          id={pin}
          position={Position.Left}
          className={`graph-handle value-pin ${input}`}
        />
      )}
      {output && (
        <Handle
          type="source"
          id={output}
          position={Position.Right}
          className="graph-handle"
        />
      )}
    </div>
  )
}

// What a wire brings into an input, in place of its box.
function WiredValue({ label }: { label: string }) {
  return (
    <span className="truncate rounded-sm bg-app px-1.5 py-0.5 text-xs text-ink ring-1 ring-line">
      ← {label}
    </span>
  )
}

// Compare's operators as people write them (Luau's ~= is "not equal").
const OPERATOR_LABELS: Record<CompareOperator, string> = {
  '==': '= equal to',
  '~=': '≠ not equal to',
  '<': '< less than',
  '<=': '≤ at most',
  '>': '> more than',
  '>=': '≥ at least',
}

const MODE_LABELS: Record<SetMode, string> = {
  set: 'Set to',
  change: 'Change by',
  toggle: 'Toggle',
}

// The variable dropdown. Until one is picked it says so (or, with none
// made yet, where to make one).
function VariableSelect({
  value,
  variables,
  onChange,
}: {
  value: VariableId | null
  variables: { id: VariableId; name: string }[]
  onChange: (variable: VariableId) => void
}) {
  return (
    <select
      aria-label="Variable"
      value={
        value !== null && variables.some((v) => v.id === value) ? value : ''
      }
      onChange={(event) => onChange(event.target.value)}
      className="h-6 w-full min-w-0 rounded-sm bg-app pr-1 pl-1.5 text-xs text-ink ring-1 ring-line outline-none hover:ring-hover focus:ring-accent"
    >
      <option value="" disabled>
        {variables.length === 0
          ? 'None yet: add one under Variables'
          : 'Pick a variable'}
      </option>
      {variables.map((v) => (
        <option key={v.id} value={v.id}>
          {v.name}
        </option>
      ))}
    </select>
  )
}

// A number or a true/false, typed in.
export function ConstantField({
  type,
  value,
  onChange,
}: {
  type: ValueType
  value: number | boolean
  onChange: (value: number | boolean) => void
}) {
  return type === 'number' ? (
    <NumberField label="Value" value={value as number} onChange={onChange} />
  ) : (
    <label className="flex items-center gap-1.5 text-note text-muted">
      <ToggleField label="Value" value={value as boolean} onChange={onChange} />
      {value ? 'true' : 'false'}
    </label>
  )
}

// The property dropdown. Until one is picked it says so; a property the
// list doesn't offer (the element doesn't have it, from a hand-edited
// file) is still shown, so you can see what it was.
function PropertySelect({
  value,
  options,
  onChange,
}: {
  value: LogicPropertyName | null
  options: LogicPropertyName[]
  onChange: (property: LogicPropertyName) => void
}) {
  const shown =
    value && !options.includes(value) ? [value, ...options] : options
  return (
    <select
      aria-label="Property"
      value={value ?? ''}
      onChange={(event) => onChange(event.target.value as LogicPropertyName)}
      className="h-6 w-full min-w-0 rounded-sm bg-app pr-1 pl-1.5 text-xs text-ink ring-1 ring-line outline-none hover:ring-hover focus:ring-accent"
    >
      {value === null && (
        <option value="" disabled>
          Pick a property
        </option>
      )}
      {shown.map((name) => (
        <option key={name} value={name}>
          {name}
        </option>
      ))}
    </select>
  )
}

// A property's value, in the box for its type.
function LogicValueField({
  name,
  value,
  onChange,
}: {
  name: LogicPropertyName
  value: LogicValue
  onChange: (value: LogicValue) => void
}) {
  const info: { type: string; min?: number; max?: number } =
    LOGIC_PROPERTIES[name]
  switch (info.type) {
    case 'number':
    case 'int':
      return (
        <NumberField
          label={name}
          value={value as number}
          min={info.min}
          max={info.max}
          integer={info.type === 'int'}
          onChange={onChange}
        />
      )
    case 'bool':
      return (
        <ToggleField
          label={name}
          value={value as boolean}
          onChange={onChange}
        />
      )
    case 'UDim2':
      return (
        <TextValueField<UDim2>
          label={name}
          value={value as UDim2}
          format={formatUDim2}
          parse={parseUDim2}
          onChange={onChange}
        />
      )
    case 'Vector2':
      return (
        <TextValueField<Vector2>
          label={name}
          value={value as Vector2}
          format={formatVector2}
          parse={parseVector2}
          onChange={onChange}
        />
      )
    default:
      return (
        <ColorField label={name} value={value as Color3} onChange={onChange} />
      )
  }
}

// A RemoteEvent's name, typed in, with the names already used in the
// graph offered as you type (a <datalist>: the browser's own suggestions
// list for a text box), so the two ends of a conversation match. Saved as
// you type; one visit to the box is one undo step.
function RemoteNameField({
  value,
  suggestions,
  onChange,
}: {
  value: string
  suggestions: string[]
  onChange: (value: string) => void
}) {
  const listId = `remotes-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  return (
    <>
      <input
        type="text"
        aria-label="RemoteEvent name"
        placeholder="RemoteEvent name"
        list={listId}
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => useDocumentStore.getState().beginGroup()}
        onBlur={() => useDocumentStore.getState().endGroup()}
        className="h-6 w-full min-w-0 rounded-sm bg-app px-1.5 font-mono text-xs text-ink ring-1 ring-line outline-none placeholder:font-sans placeholder:text-muted hover:ring-hover focus:ring-accent"
      />
      <datalist id={listId}>
        {suggestions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </>
  )
}

// The animation dropdown, by name, in the order they were made. Until one
// is picked it says so (or, with none made yet, that there are none).
function AnimationSelect({
  value,
  onChange,
}: {
  value: string | null
  onChange: (id: string) => void
}) {
  // The animations object itself, which only changes when they do. (A
  // list made inside the selector would be new on every read, and React
  // would redraw forever.)
  const byId = useDocumentStore((state) => state.document.animations)
  const animations = Object.values(byId ?? {})
  return (
    <select
      aria-label="Animation"
      value={
        value !== null && animations.some((a) => a.id === value) ? value : ''
      }
      onChange={(event) => onChange(event.target.value)}
      className="h-6 w-full min-w-0 rounded-sm bg-app pr-1 pl-1.5 text-xs text-ink ring-1 ring-line outline-none hover:ring-hover focus:ring-accent"
    >
      <option value="" disabled>
        {animations.length === 0 ? 'No animations yet' : 'Pick an animation'}
      </option>
      {animations.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
    </select>
  )
}
