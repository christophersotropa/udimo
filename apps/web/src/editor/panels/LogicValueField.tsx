import {
  formatUDim2,
  formatVector2,
  parseUDim2,
  parseVector2,
} from '../../lib/robloxText.ts'
import {
  LOGIC_PROPERTIES,
  type LogicPropertyName,
  type LogicValue,
} from '../../model/logicProperties.ts'
import type { Color3, UDim2, Vector2 } from '../../model/types.ts'
import {
  ColorField,
  NumberField,
  TextValueField,
  ToggleField,
} from './fields.tsx'

// Shared by the logic graph's property nodes and the animation timeline's
// keyframe inspector (in its own file, so the timeline doesn't load the
// graph's React Flow code with it).
// A property's value, in the box for its type.
export function LogicValueField({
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
