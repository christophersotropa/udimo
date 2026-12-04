import { isImageClass, isTextClass } from './classes.ts'
import { resolveProps } from './defaults.ts'
import type { ClassName, Color3, UDim2, UiNode, Vector2 } from './types.ts'

// The properties the logic graph's "Set property" and "Tween" actions can
// change while the game runs. Plain TypeScript, no React.
//
// A short list, not every property: the ones that make sense to change
// as the UI is used (move it, resize it, recolour it, fade it). Each says
// its value's type, which elements have it, and whether TweenService can
// animate it: numbers, UDim2s, Vector2s and colours can be tweened, but a
// true/false (Visible) or a whole number like ZIndex only jumps.

export type LogicValueType =
  | 'number' // any number (Rotation, transparency...)
  | 'int' // a whole number (ZIndex, LayoutOrder)
  | 'bool'
  | 'UDim2'
  | 'Vector2'
  | 'Color3'

export type LogicValue = number | boolean | UDim2 | Vector2 | Color3

type PropertyInfo = {
  type: LogicValueType
  // Which elements have it: every element, text ones, image ones, or only
  // a CanvasGroup.
  on: 'all' | 'text' | 'image' | 'CanvasGroup'
  tween: boolean
  min?: number
  max?: number
}

export const LOGIC_PROPERTIES = {
  Position: { type: 'UDim2', on: 'all', tween: true },
  Size: { type: 'UDim2', on: 'all', tween: true },
  AnchorPoint: { type: 'Vector2', on: 'all', tween: true },
  Rotation: { type: 'number', on: 'all', tween: true },
  BackgroundColor3: { type: 'Color3', on: 'all', tween: true },
  BackgroundTransparency: {
    type: 'number',
    on: 'all',
    tween: true,
    min: 0,
    max: 1,
  },
  Visible: { type: 'bool', on: 'all', tween: false },
  ZIndex: { type: 'int', on: 'all', tween: false },
  LayoutOrder: { type: 'int', on: 'all', tween: false },
  TextColor3: { type: 'Color3', on: 'text', tween: true },
  TextTransparency: { type: 'number', on: 'text', tween: true, min: 0, max: 1 },
  TextSize: { type: 'number', on: 'text', tween: true, min: 1, max: 100 },
  ImageColor3: { type: 'Color3', on: 'image', tween: true },
  ImageTransparency: {
    type: 'number',
    on: 'image',
    tween: true,
    min: 0,
    max: 1,
  },
  GroupColor3: { type: 'Color3', on: 'CanvasGroup', tween: true },
  GroupTransparency: {
    type: 'number',
    on: 'CanvasGroup',
    tween: true,
    min: 0,
    max: 1,
  },
} as const satisfies Record<string, PropertyInfo>

export type LogicPropertyName = keyof typeof LOGIC_PROPERTIES

export function isLogicProperty(name: string): name is LogicPropertyName {
  return Object.hasOwn(LOGIC_PROPERTIES, name)
}

// True if an element of `className` has the property. (null: no element
// yet, so only the properties every element has.)
export function propertyFits(
  className: ClassName | null,
  name: LogicPropertyName,
): boolean {
  const { on } = LOGIC_PROPERTIES[name]
  if (on === 'all') return true
  if (className === null) return false
  if (on === 'text') return isTextClass(className)
  if (on === 'image') return isImageClass(className)
  return className === on
}

// What a property is offered for: setting it (Set property), animating it
// (Tween: only what TweenService can animate), or reading it into a value
// wire (Get property: only numbers and true/false, the types wires carry).
export type PropertyUse = 'set' | 'tween' | 'read'

// True if a property's value can go down a value wire (a number or a
// true/false).
export const isReadable = (name: LogicPropertyName) =>
  LOGIC_PROPERTIES[name].type !== 'UDim2' &&
  LOGIC_PROPERTIES[name].type !== 'Vector2' &&
  LOGIC_PROPERTIES[name].type !== 'Color3'

// The properties to offer for an element of `className`, in list order.
export function propertiesFor(
  className: ClassName | null,
  use: PropertyUse,
): LogicPropertyName[] {
  return (Object.keys(LOGIC_PROPERTIES) as LogicPropertyName[]).filter(
    (name) =>
      propertyFits(className, name) &&
      (use !== 'tween' || LOGIC_PROPERTIES[name].tween) &&
      (use !== 'read' || isReadable(name)),
  )
}

// A value for a property: the element's own current value if there is an
// element (so a Tween starts out at where it is now, ready to be changed),
// otherwise a plain starting value for the type.
export function startingValue(
  name: LogicPropertyName,
  element: UiNode | null,
): LogicValue {
  if (element && propertyFits(element.className, name)) {
    return resolveProps(element)[name] as LogicValue
  }
  switch (LOGIC_PROPERTIES[name].type) {
    case 'number':
    case 'int':
      return 0
    case 'bool':
      return true
    case 'UDim2':
      return { xs: 0, xo: 0, ys: 0, yo: 0 }
    case 'Vector2':
      return { x: 0, y: 0 }
    case 'Color3':
      return { r: 1, g: 1, b: 1 }
  }
}

const isNumber = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v)
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

// True if `value` is the right shape for a property's type (for reading
// project files, which may have been edited by hand).
export function isValueOf(name: LogicPropertyName, value: unknown): boolean {
  switch (LOGIC_PROPERTIES[name].type) {
    case 'number':
      return isNumber(value)
    case 'int':
      return isNumber(value) && Number.isInteger(value)
    case 'bool':
      return typeof value === 'boolean'
    case 'UDim2':
      return (
        isRecord(value) &&
        isNumber(value.xs) &&
        isNumber(value.xo) &&
        isNumber(value.ys) &&
        isNumber(value.yo)
      )
    case 'Vector2':
      return isRecord(value) && isNumber(value.x) && isNumber(value.y)
    case 'Color3':
      return (
        isRecord(value) &&
        [value.r, value.g, value.b].every(
          (c) => isNumber(c) && c >= 0 && c <= 1,
        )
      )
  }
}
