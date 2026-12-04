import {
  canTarget,
  chainFrom,
  elementNeed,
  elementProblem,
  GRAPH_NODE_KINDS,
  type GraphNode,
  type GraphNodeId,
  type GraphNodeKind,
  isEvent,
  isUsable,
  settingsOf,
  settingsProblem,
} from '../model/graph.ts'
import {
  LOGIC_PROPERTIES,
  type LogicPropertyName,
  type LogicValue,
} from '../model/logicProperties.ts'
import type { Color3, UDim2, Vector2 } from '../model/types.ts'
import type { Value } from './instances.ts'
import { luauString } from './luauString.ts'
import { luauValue, num } from './luauValue.ts'
import type { NodeId, UiDocument } from '../model/types.ts'
import { AMBIGUOUS_NOTE, elementPath, luauIdentifier } from './scripts.ts'

// Compiles the logic graph (model/graph.ts) into the Luau of a LocalScript
// that sits in the ScreenGui. A LocalScript, because button presses and
// the mouse happen on the player's device. The code is meant to be read:
// one variable per element it uses, then one handler per event, each
// with a comment saying when it runs.

export const LOGIC_SCRIPT_NAME = 'Logic'

// Each event's Roblox signal, and how its comment reads.
const EVENTS: Partial<
  Record<GraphNodeKind, { signal: string; when: (name: string) => string }>
> = {
  Activated: { signal: 'Activated', when: (name) => `${name} is pressed` },
  MouseEnter: {
    signal: 'MouseEnter',
    when: (name) => `the mouse moves onto ${name}`,
  },
  MouseLeave: {
    signal: 'MouseLeave',
    when: (name) => `the mouse moves off ${name}`,
  },
}

// A property's value as Luau, written the way the builder script writes
// that type (offsets in whole pixels, colours as Color3.fromRGB...).
function logicValue(name: LogicPropertyName, value: LogicValue): string {
  const typed = ((): Value => {
    switch (LOGIC_PROPERTIES[name].type) {
      case 'number':
        return { type: 'float', value: value as number }
      case 'int':
        return { type: 'int', value: Math.round(value as number) }
      case 'bool':
        return { type: 'bool', value: value as boolean }
      case 'UDim2': {
        const v = value as UDim2
        const yo = Math.round(v.yo)
        return { type: 'UDim2', value: { ...v, xo: Math.round(v.xo), yo } }
      }
      case 'Vector2':
        return { type: 'Vector2', value: value as Vector2 }
      case 'Color3':
        return { type: 'Color3', value: value as Color3 }
    }
  })()
  return luauValue(typed)
}

// Each action's lines of Luau (indented inside its handler later), given
// the graph node and its element's variable (unused by Wait, which has no
// element). Only called for usable nodes, so a SetProperty or Tween has a
// property here.
const ACTIONS: Partial<
  Record<GraphNodeKind, (node: GraphNode, v: string) => string[]>
> = {
  Show: (_, v) => [`${v}.Visible = true`],
  Hide: (_, v) => [`${v}.Visible = false`],
  ToggleVisible: (_, v) => [`${v}.Visible = not ${v}.Visible`],
  SetText: (node, v) => [`${v}.Text = ${luauString(settingsOf(node).text)}`],
  SetProperty: (node, v) => {
    const { property, value } = settingsOf(node)
    return [`${v}.${property} = ${logicValue(property!, value!)}`]
  },
  // TweenService:Create(element, how, { Property = target }) makes the
  // animation and :Play() starts it. Waiting for it to finish (Completed)
  // needs it kept in a variable.
  Tween: (node, v) => {
    const s = settingsOf(node)
    const info = `TweenInfo.new(${num(s.seconds)}, Enum.EasingStyle.${s.easingStyle}, Enum.EasingDirection.${s.easingDirection})`
    const goal = `\t${s.property} = ${logicValue(s.property!, s.value!)},`
    const create = `TweenService:Create(${v}, ${info}, {`
    return s.waitToFinish
      ? [
          `local tween = ${create}`,
          goal,
          '})',
          'tween:Play()',
          'tween.Completed:Wait() -- until it finishes',
        ]
      : [create, goal, '}):Play()']
  },
  Wait: (node) => [`task.wait(${num(settingsOf(node).seconds)})`],
}

// Every element's place in Explorer order (top to bottom), so the script
// lists things in the order you'd find them.
function treeOrder(doc: UiDocument): Map<NodeId, number> {
  const order = new Map<NodeId, number>()
  const visit = (id: NodeId) => {
    order.set(id, order.size)
    for (const childId of doc.nodes[id].children) visit(childId)
  }
  visit(doc.rootId)
  return order
}

// The compiled script: its source, and for each of its lines (in order)
// the graph nodes that line comes from, so the editor's code preview can
// light up a selected node's lines. (A small "source map".) A variable's
// line belongs to every graph node using that element; a handler's
// comment, Connect and end lines to its event; an action's line to the
// action. Lines that belong to nothing (the header, blank lines) have [].
export type CompiledLogic = {
  source: string
  lines: GraphNodeId[][]
}

// The LocalScript's source, or null if the graph makes no handler (no
// graph, or no event with an element and at least one action after it).
// Graph nodes without a usable element are left out.
export function logicScriptSource(doc: UiDocument): string | null {
  return compileLogic(doc)?.source ?? null
}

// The same, with where each line came from (see CompiledLogic).
export function compileLogic(doc: UiDocument): CompiledLogic | null {
  const graph = doc.logic
  if (!graph) return null
  const order = treeOrder(doc)
  const kindOrder = Object.keys(GRAPH_NODE_KINDS)

  // Each handler: its event and the actions that will be written.
  const handlers = Object.values(graph.nodes)
    .filter((node) => isEvent(node) && canTarget(doc, node, node.element))
    .map((event) => ({
      event,
      actions: chainFrom(graph, event.id).filter(
        (action) => ACTIONS[action.kind] && isUsable(doc, action),
      ),
    }))
    .filter((handler) => handler.actions.length > 0)
    // Explorer order, then the order events are listed in.
    .sort(
      (a, b) =>
        order.get(a.event.element!)! - order.get(b.event.element!)! ||
        kindOrder.indexOf(a.event.kind) - kindOrder.indexOf(b.event.kind),
    )
  if (handlers.length === 0) return null

  // A variable for every element used, in Explorer order, and the graph
  // nodes written into the script that use each one. (Wait has none.)
  const elements = new Set<NodeId>()
  const usedBy = new Map<NodeId, GraphNodeId[]>()
  const addUse = (node: GraphNode) => {
    if (node.element === null) return
    elements.add(node.element)
    const list = usedBy.get(node.element) ?? []
    if (!list.includes(node.id)) list.push(node.id)
    usedBy.set(node.element!, list)
  }
  for (const { event, actions } of handlers) {
    addUse(event)
    actions.forEach(addUse)
  }

  // Names the script itself uses, so no element's variable takes them.
  const used = new Set([
    'gui',
    'script',
    'game',
    'task',
    'tween',
    'TweenService',
  ])
  const variables = new Map<NodeId, string>()
  const lines: { text: string; from: GraphNodeId[] }[] = []
  const write = (from: GraphNodeId[], ...texts: string[]) => {
    for (const text of texts) lines.push({ text, from })
  }
  write(
    [],
    "-- Made with Udimo from this ScreenGui's logic graph. To change what it",
    '-- does, edit the graph in Udimo and export again: changes made here are',
    '-- replaced by the next export.',
    '',
  )
  // TweenService, if any action tweens: a Roblox service, fetched once.
  const tweens = handlers.flatMap(({ actions }) =>
    actions.filter((action) => action.kind === 'Tween').map((a) => a.id),
  )
  if (tweens.length > 0) {
    write(
      [...new Set(tweens)],
      'local TweenService = game:GetService("TweenService")',
    )
  }
  write([], 'local gui = script.Parent', '')
  for (const id of [...elements].sort(
    (a, b) => order.get(a)! - order.get(b)!,
  )) {
    const variable = luauIdentifier(doc.nodes[id].name, used, 'element')
    variables.set(id, variable)
    const { path, ambiguous } = elementPath(doc, id)
    const from = usedBy.get(id) ?? []
    if (ambiguous) write(from, ...AMBIGUOUS_NOTE)
    write(from, `local ${variable} = ${path}`)
  }

  const variableOf = (node: GraphNode) =>
    node.element === null ? '' : variables.get(node.element)!
  for (const { event, actions } of handlers) {
    const { signal, when } = EVENTS[event.kind]!
    const name = doc.nodes[event.element!].name.replace(/\n/g, ' ')
    write([], '')
    write(
      [event.id],
      `-- When ${when(name)}`,
      `${variableOf(event)}.${signal}:Connect(function()`,
    )
    for (const action of actions) {
      const code = ACTIONS[action.kind]!(action, variableOf(action))
      write([action.id], ...code.map((line) => `\t${line}`))
    }
    write([event.id], 'end)')
  }
  return {
    source: lines.map((line) => line.text).join('\n') + '\n',
    lines: lines.map((line) => line.from),
  }
}

// Why a graph node isn't in the script, or null if it is (has lines).
// For the code preview, when the node you've selected has no lines.
export function leftOutReason(
  doc: UiDocument,
  compiled: CompiledLogic | null,
  id: GraphNodeId,
): string | null {
  const node = doc.logic?.nodes[id]
  if (!node) return null
  if (compiled?.lines.some((from) => from.includes(id))) return null
  const problem = elementProblem(doc, node)
  if (problem === 'none') return 'it has no element yet'
  if (problem === 'deleted') return 'its element was deleted'
  if (problem === 'unsuitable') return `it needs ${elementNeed(node.kind)}`
  const settings = settingsProblem(doc, node)
  if (settings) return settings
  return isEvent(node)
    ? 'nothing happens after it yet; wire an action after it'
    : 'no event leads to it yet; wire one to it'
}
