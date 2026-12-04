import type { ReactNode } from 'react'
import {
  formatUDim2,
  formatVector2,
  parseUDim2,
  parseVector2,
} from '../../lib/robloxText.ts'
import { EASING_DIRECTION, EASING_STYLE, enumNames } from '../../model/enums.ts'
import {
  type GraphNode,
  type NodeSettings,
  settingsOf,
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
}: {
  node: GraphNode
  className: ClassName | null // its element's class, if it has one
}) {
  const s = settingsOf(node)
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

  if (node.kind === 'SetProperty' || node.kind === 'Tween') {
    const tween = node.kind === 'Tween'
    rows.push(
      <Field key="property" label="Property">
        <PropertySelect
          value={s.property}
          options={propertiesFor(className, tween)}
          onChange={(property) =>
            useDocumentStore.getState().setGraphNodeProperty(node.id, property)
          }
        />
      </Field>,
    )
    if (s.property) {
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

  if (rows.length === 0) return null
  return (
    <div className="nodrag nowheel flex cursor-default flex-col gap-1 border-t border-line py-1.5">
      {rows}
    </div>
  )
}

// One labelled line: a short name on the left, the box(es) on the right.
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-h-6 grid-cols-[3.25rem_minmax(0,1fr)] items-center gap-2 px-2.5">
      <span className="truncate text-note text-muted">{label}</span>
      <div className="flex min-w-0 items-center gap-1">{children}</div>
    </div>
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
