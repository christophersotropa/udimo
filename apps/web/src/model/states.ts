import { isImageClass, isTextClass } from './classes.ts'
import { resolveProps } from './defaults.ts'
import type { ClassName, ElementStates, StateProps, UiNode } from './types.ts'

// Hover and press states: how an element looks while the mouse is over it,
// and (a button) while it's held down, set on the Design side like CSS's
// :hover and :active. The exported LocalScript tweens between the looks
// (see export/logic.ts). Plain TypeScript, no React.

// What a look can change, in the order the Properties panel lists them.
export const STATE_PROPERTIES = [
  'BackgroundColor3',
  'BackgroundTransparency',
  'TextColor3',
  'TextTransparency',
  'ImageColor3',
  'ImageTransparency',
  'Size',
  'Rotation',
] as const satisfies readonly (keyof StateProps)[]

export type StateProperty = (typeof STATE_PROPERTIES)[number]

// How long a change of look takes, in seconds, unless set: quick enough to
// feel instant, slow enough to look smooth.
export const DEFAULT_STATE_SECONDS = 0.15

// Only buttons get Roblox's press events (MouseButton1Down and Up).
export const canBePressed = (className: ClassName) =>
  className === 'TextButton' || className === 'ImageButton'

// True if an element of this class has the property (text and image
// properties only on text and image elements).
export function stateFits(className: ClassName, name: StateProperty): boolean {
  if (name.startsWith('Text')) return isTextClass(className)
  if (name.startsWith('Image')) return isImageClass(className)
  return true
}

// The looks to tween between, each listing every property any look
// changes, so moving from one look to another always sets all of them:
// - normal: the element as designed.
// - hover: normal with the hover look on top.
// - pressed: hover with the pressed look on top (held down, the mouse is
//   still over it). Buttons only.
// A look with nothing in it is left out. null if neither look changes
// anything this element has (so it needs no script).
export type Looks = {
  normal: StateProps
  hover?: StateProps
  pressed?: StateProps
}

export function looksOf(node: UiNode): Looks | null {
  const { hover = {}, pressed = {} } = node.states ?? {}
  const usable = (look: StateProps): StateProps => {
    const kept: StateProps = {}
    for (const name of STATE_PROPERTIES) {
      if (look[name] !== undefined && stateFits(node.className, name)) {
        Object.assign(kept, { [name]: look[name] })
      }
    }
    return kept
  }
  const hoverLook = usable(hover)
  const pressedLook = canBePressed(node.className) ? usable(pressed) : {}
  const changed = STATE_PROPERTIES.filter(
    (name) => name in hoverLook || name in pressedLook,
  )
  if (changed.length === 0) return null
  const designed = resolveProps(node)
  const normal: StateProps = {}
  for (const name of changed) Object.assign(normal, { [name]: designed[name] })
  const looks: Looks = { normal }
  if (Object.keys(hoverLook).length > 0)
    looks.hover = { ...normal, ...hoverLook }
  if (Object.keys(pressedLook).length > 0) {
    looks.pressed = { ...normal, ...hoverLook, ...pressedLook }
  }
  return looks
}

// How long a change of look takes on this element.
export const stateSeconds = (node: UiNode) =>
  node.states?.seconds ?? DEFAULT_STATE_SECONDS

export type LookName = 'hover' | 'pressed'

// The states with one property of one look set to `value`, or taken out
// (undefined). A look left empty goes, and so do states left with nothing
// in them (undefined), keeping project files tidy.
export function withLookProperty(
  states: ElementStates | undefined,
  look: LookName,
  name: StateProperty,
  value: StateProps[StateProperty] | undefined,
): ElementStates | undefined {
  const next: ElementStates = structuredClone(states ?? {})
  const props: StateProps = { ...next[look] }
  if (value === undefined) delete props[name]
  else Object.assign(props, { [name]: value })
  if (Object.keys(props).length > 0) next[look] = props
  else delete next[look]
  return next.hover || next.pressed ? next : undefined
}

// What a property starts at when it's added to a look: what the element
// shows just before that look (pressed sits on hover, hover on normal).
export function lookStartValue(
  node: UiNode,
  look: LookName,
  name: StateProperty,
) {
  const hover = node.states?.hover?.[name]
  if (look === 'pressed' && hover !== undefined) return structuredClone(hover)
  return structuredClone(resolveProps(node)[name])
}

// The element as it looks in `look`, for previewing on the canvas: its
// props with the look on top, chosen the way the exported script chooses
// (a button with no pressed look shows its hover look while pressed).
export function nodeInLook(node: UiNode, look: LookName): UiNode {
  const looks = looksOf(node)
  if (!looks) return node
  const shown =
    (look === 'pressed' && looks.pressed) || looks.hover || looks.normal
  return { ...node, props: { ...node.props, ...shown } }
}
