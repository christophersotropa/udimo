import { playableTracks } from './animations.ts'
import { isTextClass } from './classes.ts'
import type { EasingDirection, EasingStyle } from './enums.ts'
import {
  isReadable,
  LOGIC_PROPERTIES,
  type LogicPropertyName,
  type LogicValue,
  propertyFits,
} from './logicProperties.ts'
import type { NodeId, UiDocument } from './types.ts'

// The logic graph: what the UI does when it's used, drawn as nodes and
// wires (like Unreal's Blueprints) and exported as a LocalScript (see
// export/logic.ts). Plain TypeScript, no React.
//
// "Node" already means an element of the UI here (UiNode), so the graph's
// boxes are called graph nodes. There are three roles:
// - an event starts a chain: "When BuyButton is pressed".
// - an action does something: "Show ShopWindow". (A Branch is an action
//   that goes one of two ways.)
// - a value works something out for others to use: "coins >= 10".
// There are two kinds of wire, joining round dots called pins:
// - flow wires run from a graph node to the action that happens next, so
//   a chain reads left to right in the order things happen.
// - value wires carry a value (a number, or true/false) from a value node
//   into another node's input, like a Branch's condition.
// Each graph node's settings live inside it, not on wires.
//
// A graph node refers to its element by id (an element reference), so it
// follows the element through renames and moves.
//
// The graph is one way: Udimo turns it into code, never code back into a
// graph (a script can hold any Luau). It's saved in the project file, so
// it round-trips there.

export type GraphNodeId = string
export type WireId = string

// Every kind of graph node, with what the editor shows for it.
// `elements` says which elements it can be pointed at: buttons only, text
// elements only, any element (every element is a GuiObject, which has
// Visible and the mouse events), or none at all (Wait).
export const GRAPH_NODE_KINDS = {
  Activated: {
    role: 'event',
    title: 'When pressed',
    hint: 'A button is clicked or tapped',
    elements: 'buttons',
  },
  MouseEnter: {
    role: 'event',
    title: 'When hovered',
    hint: 'The mouse moves onto an element',
    elements: 'any',
  },
  MouseLeave: {
    role: 'event',
    title: 'When hover ends',
    hint: 'The mouse moves off an element',
    elements: 'any',
  },
  MouseButton1Down: {
    role: 'event',
    title: 'When pressed down',
    hint: 'A button is pushed, before it’s let go',
    elements: 'buttons',
  },
  MouseButton1Up: {
    role: 'event',
    title: 'When released',
    hint: 'A press on a button is let go over it',
    elements: 'buttons',
  },
  TextSubmitted: {
    role: 'event',
    title: 'When text is submitted',
    hint: 'Enter is pressed in a text box',
    elements: 'textbox',
  },
  OnClientEvent: {
    role: 'event',
    title: 'When the server says',
    hint: 'A server script fires a RemoteEvent to this player',
    elements: 'none',
  },
  Start: {
    role: 'event',
    title: 'When the UI starts',
    hint: 'Once, when the game loads the UI (say, to hide pages)',
    elements: 'none',
  },
  Show: {
    role: 'action',
    title: 'Show',
    hint: 'Make an element visible',
    elements: 'any',
  },
  Hide: {
    role: 'action',
    title: 'Hide',
    hint: 'Make an element invisible',
    elements: 'any',
  },
  ToggleVisible: {
    role: 'action',
    title: 'Toggle visibility',
    hint: 'Show it if hidden, hide it if shown',
    elements: 'any',
  },
  SetText: {
    role: 'action',
    title: 'Set text',
    hint: 'Change what a label, button or text box says',
    elements: 'text',
  },
  SetProperty: {
    role: 'action',
    title: 'Set property',
    hint: 'Change a property at once, like a colour or size',
    elements: 'any',
  },
  Tween: {
    role: 'action',
    title: 'Tween',
    hint: 'Animate a property smoothly (TweenService)',
    elements: 'any',
  },
  Wait: {
    role: 'action',
    title: 'Wait',
    hint: 'Pause before the next action',
    elements: 'none',
  },
  PlayAnimation: {
    role: 'action',
    title: 'Play animation',
    hint: 'Play a keyframe animation (again from the start if it’s playing)',
    elements: 'none',
  },
  FireServer: {
    role: 'action',
    title: 'Tell the server',
    hint: 'Fire a RemoteEvent for a server script, like a purchase',
    elements: 'none',
  },
  Branch: {
    role: 'action',
    title: 'Branch',
    hint: 'If a condition is true do one thing, otherwise another',
    elements: 'none',
  },
  SetVariable: {
    role: 'action',
    title: 'Set variable',
    hint: 'Set, change or toggle a variable',
    elements: 'none',
  },
  Compare: {
    role: 'value',
    title: 'Compare',
    hint: 'Is one number equal to, less or more than another?',
    elements: 'none',
  },
  GetProperty: {
    role: 'value',
    title: 'Get property',
    hint: 'An element’s property now, like Visible or a transparency',
    elements: 'any',
  },
  GetVariable: {
    role: 'value',
    title: 'Get variable',
    hint: 'A variable’s value, to compare or wire in',
    elements: 'none',
  },
} as const satisfies Record<
  string,
  {
    role: 'event' | 'action' | 'value'
    title: string
    hint: string
    elements: 'buttons' | 'text' | 'textbox' | 'any' | 'none'
  }
>

export type GraphNodeKind = keyof typeof GRAPH_NODE_KINDS

export type GraphNode = {
  id: GraphNodeId
  kind: GraphNodeKind
  // Where it sits on the graph's canvas, in graph pixels.
  at: { x: number; y: number }
  // The element it listens to (an event) or changes (an action). null
  // until one is picked; a node without one is left out of the script.
  // (Always null for a kind that takes none, like Wait.)
  element: NodeId | null
  // The rest of its settings, for the kinds that have any (see
  // NodeSettings). Missing ones take their defaults (settingsOf).
  settings?: NodeSettings
}

// A graph node's settings beyond its element. Which ones a node uses
// depends on its kind:
// - SetText: text.
// - SetProperty: property, value (what it's set to).
// - Tween: property, value (what it animates to), seconds (how long),
//   easingStyle and easingDirection (how it speeds up and slows down),
//   waitToFinish (the next action waits until it's done).
// - Wait: seconds.
// - Compare: operator, and a and b (each side's number, unless a value
//   wire brings one in).
// - GetVariable: variable.
// - SetVariable: variable, mode (set it, change it by an amount, or
//   toggle it), value (the amount, unless a value wire brings one in).
export type NodeSettings = {
  text?: string
  property?: LogicPropertyName | null
  value?: LogicValue
  seconds?: number
  easingStyle?: EasingStyle
  easingDirection?: EasingDirection
  waitToFinish?: boolean
  operator?: CompareOperator
  a?: number
  b?: number
  variable?: VariableId | null
  mode?: SetMode
  // Tell the server, When the server says: the RemoteEvent's name, in
  // ReplicatedStorage.
  remote?: string
  // Play animation: which animation (an id in UiDocument.animations).
  animation?: string | null
}

// Compare's operators, as Luau writes them (~= is "not equal").
export const COMPARE_OPERATORS = ['==', '~=', '<', '<=', '>', '>='] as const
export type CompareOperator = (typeof COMPARE_OPERATORS)[number]

// What Set variable does: set it to a value, change a number by an amount
// (coins += 1), or toggle a true/false (isOpen = not isOpen).
export const SET_MODES = ['set', 'change', 'toggle'] as const
export type SetMode = (typeof SET_MODES)[number]

// A node's settings with the defaults filled in. TweenService's own
// default easing is Quad, Out (quick at first, gently settling).
export function settingsOf(node: GraphNode) {
  return {
    text: '',
    property: null,
    seconds: node.kind === 'Tween' ? 0.3 : 1,
    easingStyle: 'Quad',
    easingDirection: 'Out',
    waitToFinish: false,
    operator: '==',
    a: 0,
    b: 0,
    variable: null,
    mode: 'set',
    remote: '',
    animation: null,
    ...node.settings,
  } satisfies NodeSettings
}

// ---------- Variables ----------

// A variable belongs to the whole graph: every handler can read and change
// it, and it keeps its value between presses (it's a local at the top of
// the script). It holds a number or a true/false (boolean).
export type VariableId = string
export type ValueType = 'number' | 'boolean'

export type LogicVariable = {
  id: VariableId
  name: string
  type: ValueType
  initial: number | boolean // its value when the game starts
}

// A plain value of a type (a variable's starting value, say).
export const zeroOf = (type: ValueType) => (type === 'number' ? 0 : false)

// `value` if it's of `type`, otherwise that type's zero.
export function valueOfType(type: ValueType, value: unknown): number | boolean {
  return typeof value === (type === 'number' ? 'number' : 'boolean')
    ? (value as number | boolean)
    : zeroOf(type)
}

// The variable a Get or Set variable node uses, if it's there.
export function variableOf(
  graph: LogicGraph,
  node: GraphNode,
): LogicVariable | null {
  const id = settingsOf(node).variable
  return id === null ? null : (graph.variables?.[id] ?? null)
}

// Set variable's mode, made to fit its variable: Change by is for numbers
// and Toggle for true/false, so a mode that doesn't fit falls back to Set.
export function setModeOf(graph: LogicGraph, node: GraphNode): SetMode {
  const { mode } = settingsOf(node)
  const type = variableOf(graph, node)?.type
  if (mode === 'change' && type !== 'number') return 'set'
  if (mode === 'toggle' && type !== 'boolean') return 'set'
  return mode
}

// True if a kind talks to the server through a RemoteEvent.
export const usesRemote = (kind: GraphNodeKind) =>
  kind === 'FireServer' || kind === 'OnClientEvent'

// A node's RemoteEvent name, without spaces round it ('' for none).
export const remoteOf = (node: GraphNode) => settingsOf(node).remote.trim()

// Every RemoteEvent name the graph's nodes use, A to Z.
export function remotesUsed(graph: LogicGraph | undefined): string[] {
  const names = Object.values(graph?.nodes ?? {})
    .filter((node) => usesRemote(node.kind))
    .map(remoteOf)
    .filter((name) => name !== '')
  return [...new Set(names)].sort()
}

// True if a kind has a property to pick (SetProperty, Tween, GetProperty).
export const usesProperty = (kind: GraphNodeKind) =>
  kind === 'SetProperty' || kind === 'Tween' || kind === 'GetProperty'

// A wire from one pin to another. `fromPin` and `toPin` name the pins;
// left out, they're a flow wire's usual ones ("next" and "in"), which is
// how files from before value wires (build 64) wrote every wire.
// - A flow wire: "after `from` (or after it goes its True or False way),
//   do `to`". At most one leaves each flow pin; many may arrive (two
//   events can lead to the same action).
// - A value wire: "`to`'s input pin `toPin` is `from`'s value". At most
//   one arrives at each input; one value can go to many.
export type Wire = {
  id: WireId
  from: GraphNodeId
  to: GraphNodeId
  fromPin?: string
  toPin?: string
}

export const fromPinOf = (wire: Wire) => wire.fromPin ?? 'next'
export const toPinOf = (wire: Wire) => wire.toPin ?? 'in'
export const isFlowWire = (wire: Wire) => toPinOf(wire) === 'in'

export type LogicGraph = {
  nodes: Record<GraphNodeId, GraphNode>
  wires: Wire[]
  variables?: Record<VariableId, LogicVariable>
  comments?: Record<string, GraphComment>
}

// ---------- Comments ----------

// A comment box: a titled, coloured area behind graph nodes, to group and
// explain them ("Shop open/close"). Moving it moves the nodes inside it.
// It's a note, not logic: the script only gets its title, as a comment
// above the handlers it holds.
export const COMMENT_COLORS = [
  'gray',
  'blue',
  'green',
  'purple',
  'amber',
  'rose',
] as const
export type CommentColor = (typeof COMMENT_COLORS)[number]

export type GraphComment = {
  id: string
  title: string
  color: CommentColor
  at: { x: number; y: number } // its top-left corner, in graph pixels
  size: { width: number; height: number }
}

// True if a graph node is inside a comment box: its top-left corner is.
export function inComment(comment: GraphComment, node: GraphNode): boolean {
  return (
    node.at.x >= comment.at.x &&
    node.at.y >= comment.at.y &&
    node.at.x <= comment.at.x + comment.size.width &&
    node.at.y <= comment.at.y + comment.size.height
  )
}

// The graph nodes inside a comment box.
export function nodesInComment(
  graph: LogicGraph,
  comment: GraphComment,
): GraphNode[] {
  return Object.values(graph.nodes).filter((node) => inComment(comment, node))
}

export const isEvent = (node: GraphNode) =>
  GRAPH_NODE_KINDS[node.kind].role === 'event'
export const isValueNode = (node: GraphNode) =>
  GRAPH_NODE_KINDS[node.kind].role === 'value'

// ---------- Pins ----------

// A graph node's pins:
// - flowIn: the "in" pin on its left (actions: something leads to it).
// - flowOut: its ways out on the right: "next", or a Branch's "true" and
//   "false".
// - inputs: value pins on the left, each with the type it takes.
// - output: the type of value it gives (a value node's "value" pin), or
//   null for none.
// Some depend on settings: a Set variable takes a value of its variable's
// type (a number to change by), and a Get variable gives one.
export type Pins = {
  flowIn: boolean
  flowOut: string[]
  inputs: { pin: string; type: ValueType }[]
  output: ValueType | null
}

export function pinsOf(graph: LogicGraph, node: GraphNode): Pins {
  const role = GRAPH_NODE_KINDS[node.kind].role
  const pins: Pins = {
    flowIn: role === 'action',
    flowOut: role === 'value' ? [] : ['next'],
    inputs: [],
    output: null,
  }
  switch (node.kind) {
    case 'Branch':
      pins.flowOut = ['true', 'false']
      pins.inputs = [{ pin: 'condition', type: 'boolean' }]
      break
    case 'Compare':
      pins.inputs = [
        { pin: 'a', type: 'number' },
        { pin: 'b', type: 'number' },
      ]
      pins.output = 'boolean'
      break
    case 'GetVariable':
      pins.output = variableOf(graph, node)?.type ?? null
      break
    case 'GetProperty': {
      // A number or a true/false, as its property is (none until picked).
      const { property } = settingsOf(node)
      if (property && isReadable(property)) {
        pins.output =
          LOGIC_PROPERTIES[property].type === 'bool' ? 'boolean' : 'number'
      }
      break
    }
    case 'SetVariable': {
      const variable = variableOf(graph, node)
      const mode = setModeOf(graph, node)
      if (variable && mode !== 'toggle') {
        pins.inputs = [{ pin: 'value', type: variable.type }]
      }
      break
    }
  }
  return pins
}

// The type a value pin carries (an input's, or an output's for "value").
function pinType(
  graph: LogicGraph,
  node: GraphNode,
  pin: string,
): ValueType | null {
  const pins = pinsOf(graph, node)
  if (pin === 'value' && pins.output) return pins.output
  return pins.inputs.find((input) => input.pin === pin)?.type ?? null
}

// The graph node that happens after `id` by way of flow pin `pin`.
export function nextNode(
  graph: LogicGraph,
  id: GraphNodeId,
  pin = 'next',
): GraphNode | null {
  const wire = graph.wires.find(
    (w) => w.from === id && isFlowWire(w) && fromPinOf(w) === pin,
  )
  return wire ? (graph.nodes[wire.to] ?? null) : null
}

// The graph node whose value is wired into input `pin` of `id`, if any.
export function valueSource(
  graph: LogicGraph,
  id: GraphNodeId,
  pin: string,
): GraphNode | null {
  const wire = graph.wires.find(
    (w) => w.to === id && !isFlowWire(w) && toPinOf(w) === pin,
  )
  return wire ? (graph.nodes[wire.from] ?? null) : null
}

// Every graph node `id` leads on to by flow wires, along all its ways.
function flowReach(graph: LogicGraph, id: GraphNodeId): Set<GraphNodeId> {
  const reached = new Set<GraphNodeId>()
  const todo = [id]
  while (todo.length > 0) {
    const at = todo.pop()!
    for (const wire of graph.wires) {
      if (wire.from === at && isFlowWire(wire) && !reached.has(wire.to)) {
        reached.add(wire.to)
        todo.push(wire.to)
      }
    }
  }
  return reached
}

// Every graph node whose value flows into `id`, however indirectly.
export function valueSources(
  graph: LogicGraph,
  id: GraphNodeId,
): Set<GraphNodeId> {
  const found = new Set<GraphNodeId>()
  const todo = [id]
  while (todo.length > 0) {
    const at = todo.pop()!
    for (const wire of graph.wires) {
      if (wire.to === at && !isFlowWire(wire) && !found.has(wire.from)) {
        found.add(wire.from)
        todo.push(wire.from)
      }
    }
  }
  return found
}

// A wire as the editor asks for one: from a pin to a pin.
export type Connection = {
  from: GraphNodeId
  fromPin: string
  to: GraphNodeId
  toPin: string
}

// True if a wire joins pins that exist and fit: a flow way out to an
// action's "in", or a value to an input of the same type. Loops aren't
// checked here (see canConnect).
export function wireFits(graph: LogicGraph, wire: Connection): boolean {
  const from = graph.nodes[wire.from]
  const to = graph.nodes[wire.to]
  if (!from || !to || from.id === to.id) return false
  if (wire.toPin === 'in') {
    return (
      pinsOf(graph, from).flowOut.includes(wire.fromPin) &&
      pinsOf(graph, to).flowIn
    )
  }
  if (wire.fromPin !== 'value') return false
  const type = pinsOf(graph, from).output
  return type !== null && pinType(graph, to, wire.toPin) === type
}

// The wire as a Connection, its pins filled in.
export const connectionOf = (wire: Wire): Connection => ({
  from: wire.from,
  fromPin: fromPinOf(wire),
  to: wire.to,
  toPin: toPinOf(wire),
})

// The actions an event sets off, in order, following the wires. Stops if
// the wires loop back to a graph node already in the chain (the editor
// won't let you draw a loop, but a hand-edited file could).
export function chainFrom(
  graph: LogicGraph,
  eventId: GraphNodeId,
): GraphNode[] {
  const chain: GraphNode[] = []
  const seen = new Set<GraphNodeId>([eventId])
  for (
    let node = nextNode(graph, eventId);
    node && !seen.has(node.id);
    node = nextNode(graph, node.id)
  ) {
    seen.add(node.id)
    chain.push(node)
  }
  return chain
}

// True if a graph node of `kind` can point at element `id`: it exists,
// isn't the ScreenGui itself, and is a button or text element if the kind
// needs one. Never, for a kind that takes no element.
export function kindFits(
  doc: UiDocument,
  kind: GraphNodeKind,
  id: NodeId | null,
): id is NodeId {
  const element = id === null ? undefined : doc.nodes[id]
  if (!element || element.parentId === null) return false
  switch (GRAPH_NODE_KINDS[kind].elements) {
    case 'any':
      return true
    case 'none':
      return false
    case 'text':
      return isTextClass(element.className)
    case 'textbox':
      return element.className === 'TextBox'
    case 'buttons':
      return (
        element.className === 'TextButton' ||
        element.className === 'ImageButton'
      )
  }
}

// What a kind's element has to be, for messages: "a button (TextButton or
// ImageButton)". (For 'any', what it mustn't be: the ScreenGui.)
export function elementNeed(kind: GraphNodeKind): string {
  switch (GRAPH_NODE_KINDS[kind].elements) {
    case 'buttons':
      return 'a button (TextButton or ImageButton)'
    case 'text':
      return 'a text element (TextLabel, TextButton or TextBox)'
    case 'textbox':
      return 'a TextBox'
    default:
      return 'an element other than the ScreenGui'
  }
}

// True if `node` can point at element `id` (see kindFits).
export function canTarget(
  doc: UiDocument,
  node: GraphNode,
  id: NodeId | null,
): id is NodeId {
  return kindFits(doc, node.kind, id)
}

// Why a graph node is left out of the script, or null if its element is
// fine:
// - 'none': no element picked yet.
// - 'deleted': the element it pointed at is gone (deleted, or cut). The id
//   stays, so undoing the delete brings the reference back with it.
// - 'unsuitable': the element is there but the node can't use it (an
//   event that needs a button, from a hand-edited file).
// Renaming or moving an element is fine: a graph node keeps its element's
// id, not its name, and the script finds it by name at export.
export type ElementProblem = 'none' | 'deleted' | 'unsuitable'

export function elementProblem(
  doc: UiDocument,
  node: GraphNode,
): ElementProblem | null {
  if (GRAPH_NODE_KINDS[node.kind].elements === 'none') return null
  if (node.element === null) return 'none'
  if (!doc.nodes[node.element]) return 'deleted'
  return canTarget(doc, node, node.element) ? null : 'unsuitable'
}

// What's wrong with a node's other settings, so it's left out of the
// script, or null if nothing:
// - SetProperty and Tween need a property, and one their element has
//   (from a hand-edited file, or a changed element).
// - Get and Set variable need a variable.
// - A Branch needs its condition wired.
// - Whatever is wired into a node has to be usable itself.
export function settingsProblem(
  doc: UiDocument,
  node: GraphNode,
): string | null {
  const graph = doc.logic ?? { nodes: {}, wires: [] }
  if (usesProperty(node.kind)) {
    const { property } = settingsOf(node)
    if (property === null) return 'it has no property picked yet'
    const element = node.element ? doc.nodes[node.element] : undefined
    if (element && !propertyFits(element.className, property)) {
      return `a ${element.className} has no ${property}`
    }
    if (node.kind === 'GetProperty' && !isReadable(property)) {
      return `${property} can’t go down a value wire (only numbers and true/false)`
    }
  }
  if (node.kind === 'GetVariable' || node.kind === 'SetVariable') {
    const { variable } = settingsOf(node)
    if (variable === null) return 'it has no variable picked yet'
    if (!variableOf(graph, node)) return 'its variable was deleted'
  }
  if (node.kind === 'PlayAnimation') {
    const { animation: id } = settingsOf(node)
    if (id === null) return 'it has no animation picked yet'
    const animation = doc.animations?.[id]
    if (!animation) return 'its animation was deleted'
    if (playableTracks(doc, animation).length === 0) {
      return `“${animation.name}” has nothing to play yet`
    }
  }
  if (usesRemote(node.kind) && remoteOf(node) === '') {
    return 'it has no RemoteEvent name yet'
  }
  if (node.kind === 'Branch' && !valueSource(graph, node.id, 'condition')) {
    return 'nothing is wired into its condition yet'
  }
  // What's wired in. (Value wires can't loop, so this ends.)
  for (const { pin } of pinsOf(graph, node).inputs) {
    const source = valueSource(graph, node.id, pin)
    if (source && !isUsable(doc, source)) {
      const title = GRAPH_NODE_KINDS[source.kind].title
      return `the “${title}” wired into it isn’t finished`
    }
  }
  return null
}

// True if a graph node can be written into the script: its element and
// its settings are fine.
export function isUsable(doc: UiDocument, node: GraphNode): boolean {
  return !elementProblem(doc, node) && !settingsProblem(doc, node)
}

// The elements a graph node of `kind` can point at, in Explorer order (top
// to bottom), keeping those whose name or class matches every word of
// `query`. For the element picker on a graph node.
export function elementChoices(
  doc: UiDocument,
  kind: GraphNodeKind,
  query = '',
): NodeId[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found: NodeId[] = []
  const visit = (id: NodeId) => {
    for (const childId of doc.nodes[id].children) {
      const { name, className } = doc.nodes[childId]
      const text = `${name} ${className}`.toLowerCase()
      if (
        kindFits(doc, kind, childId) &&
        words.every((word) => text.includes(word))
      ) {
        found.push(childId)
      }
      visit(childId)
    }
  }
  visit(doc.rootId)
  return found
}

// True if a wire may run between these pins: they fit (wireFits), and it
// wouldn't make a loop: `from` mustn't already come after `to` (flow), or
// take its value from `to` (value). A wire already on a flow way out or a
// value input is fine: the new one replaces it (see connectGraphNodes).
export function canConnect(graph: LogicGraph, wire: Connection): boolean {
  if (!wireFits(graph, wire)) return false
  return wire.toPin === 'in'
    ? !flowReach(graph, wire.to).has(wire.from)
    : !valueSources(graph, wire.from).has(wire.to)
}

// Graph nodes whose element was in `before` but is gone in `after` (it
// was deleted or cut in between), so the editor can say so at once.
export function lostReferences(
  before: UiDocument,
  after: UiDocument,
): GraphNode[] {
  return Object.values(after.logic?.nodes ?? {}).filter(
    (node) =>
      node.element !== null &&
      !after.nodes[node.element] &&
      Boolean(before.nodes[node.element]) &&
      before.logic?.nodes[node.id]?.element === node.element,
  )
}

// The roles in the order menus list them.
const ROLES = ['event', 'action', 'value'] as const
const roleOf = (kind: GraphNodeKind) => GRAPH_NODE_KINDS[kind].role

// The node kinds the "Add node" menu lists for a search, events first,
// then actions, then values, matching the title, the hint or the kind's own name. `actionsOnly` when
// the new node will be wired after another (only actions can be). `keep`
// narrows the list further, e.g. to the kinds that fit an element dropped
// from the Explorer.
export function searchGraphKinds(
  query: string,
  actionsOnly = false,
  keep: (kind: GraphNodeKind) => boolean = () => true,
): GraphNodeKind[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return (Object.keys(GRAPH_NODE_KINDS) as GraphNodeKind[])
    .filter((kind) => {
      const info = GRAPH_NODE_KINDS[kind]
      if (actionsOnly && info.role !== 'action') return false
      if (!keep(kind)) return false
      const text = `${info.title} ${info.hint} ${kind}`.toLowerCase()
      return words.every((word) => text.includes(word))
    })
    .sort((a, b) => ROLES.indexOf(roleOf(a)) - ROLES.indexOf(roleOf(b)))
}
