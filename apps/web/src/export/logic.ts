import {
  elementNeed,
  elementProblem,
  GRAPH_NODE_KINDS,
  type GraphNode,
  type GraphNodeId,
  type GraphNodeKind,
  isEvent,
  inComment,
  isUsable,
  isValueNode,
  nextNode,
  remoteOf,
  usesRemote,
  setModeOf,
  settingsOf,
  settingsProblem,
  valueOfType,
  valueSource,
  valueSources,
  variableOf,
  type VariableId,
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
import { looksOf, stateSeconds } from '../model/states.ts'
import {
  animatedElements,
  animationLength,
  playableTracks,
} from '../model/animations.ts'
import type { NodeId, UiDocument } from '../model/types.ts'
import { AMBIGUOUS_NOTE, elementPath, luauIdentifier } from './scripts.ts'

// Compiles the logic graph (model/graph.ts) into the Luau of a LocalScript
// that sits in the ScreenGui. A LocalScript, because button presses and
// the mouse happen on the player's device. The code is meant to be read:
// one variable per element it uses, then one handler per event, each
// with a comment saying when it runs.

export const LOGIC_SCRIPT_NAME = 'Logic'

// Each event's Roblox signal, and how its comment reads.
// `parameters`: what the handler takes from the signal, and `guard`: a
// first line that stops it early (both for FocusLost).
const EVENTS: Partial<
  Record<
    GraphNodeKind,
    {
      signal: string
      when: (name: string) => string
      parameters?: string
      guard?: string
    }
  >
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
  MouseButton1Down: {
    signal: 'MouseButton1Down',
    when: (name) => `${name} is pressed down`,
  },
  MouseButton1Up: {
    signal: 'MouseButton1Up',
    when: (name) => `${name} is released`,
  },
  // FocusLost fires whenever the text box stops being typed in; its first
  // value says whether Enter did it. Only Enter counts as submitting.
  OnClientEvent: {
    signal: 'OnClientEvent',
    when: (name) => `the server fires ${luauString(name)}`,
  },
  TextSubmitted: {
    signal: 'FocusLost',
    when: (name) => `Enter is pressed in ${name}`,
    parameters: 'enterPressed',
    guard: 'if not enterPressed then return end',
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
  FireServer: (_, remote) => [`${remote}:FireServer()`],
  PlayAnimation: (_, animation) => [`playAnimation(${animation})`],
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
// light up a selected node's lines. (A small "source map".) An element's
// or variable's line belongs to every graph node using it; a handler's
// comment, Connect and end lines to its event; an action's lines to the
// action, and to any value nodes wired into it (a Compare lights up the
// "if" it decides). Lines that belong to nothing (the header, blank
// lines) have [].
export type CompiledLogic = {
  source: string
  lines: GraphNodeId[][]
  // The RemoteEvents the script uses, A to Z (the builder script makes any
  // that are missing).
  remotes: string[]
}

// The LocalScript's source, or null if the graph makes no handler (no
// graph, or no event with an element and at least one action after it).
// Graph nodes that aren't usable (no element, no property...) are left out.
export function logicScriptSource(doc: UiDocument): string | null {
  return compileLogic(doc)?.source ?? null
}

// One step of a handler, worked out before any code is written: an action,
// or a Branch with the steps for each way it can go.
type Step = {
  node: GraphNode
  branch?: { yes: Step[]; no: Step[] }
}

// The steps that follow `id` out of its flow pin `pin`, in order. Actions
// that aren't usable are skipped, as if they weren't there; a Branch that
// isn't usable (no condition) ends the chain, since it can't go either
// way. `path`: graph nodes already on the way here, so a loop (only
// possible in a hand-edited file) stops.
function stepsFrom(
  doc: UiDocument,
  id: GraphNodeId,
  pin: string,
  path: ReadonlySet<GraphNodeId>,
): Step[] {
  const graph = doc.logic!
  const steps: Step[] = []
  const seen = new Set(path)
  for (
    let node = nextNode(graph, id, pin);
    node && !seen.has(node.id);
    node = nextNode(graph, node.id)
  ) {
    seen.add(node.id)
    const usable = isUsable(doc, node)
    if (node.kind === 'Branch') {
      if (usable) {
        const yes = stepsFrom(doc, node.id, 'true', seen)
        const no = stepsFrom(doc, node.id, 'false', seen)
        if (yes.length > 0 || no.length > 0) {
          steps.push({ node, branch: { yes, no } })
        }
      }
      break // a Branch's ways out are True and False, not "next"
    }
    if (usable) steps.push({ node })
  }
  return steps
}

// Every graph node in some steps, Branches' ways included.
function stepNodes(steps: Step[]): GraphNode[] {
  return steps.flatMap(({ node, branch }) => [
    node,
    ...(branch ? [...stepNodes(branch.yes), ...stepNodes(branch.no)] : []),
  ])
}

// The same, with where each line came from (see CompiledLogic).
export function compileLogic(doc: UiDocument): CompiledLogic | null {
  // (A document with hover or press looks but no graph still gets a
  // script, so the graph may be empty.)
  const graph = doc.logic ?? { nodes: {}, wires: [] }
  const order = treeOrder(doc)
  const kindOrder = Object.keys(GRAPH_NODE_KINDS)

  // Each handler: its event and the steps it runs. "When the UI starts"
  // has no element, so it's not a handler: its steps run once, at the end
  // of the script (see below).
  const withSteps = Object.values(graph.nodes)
    .filter((node) => isEvent(node) && isUsable(doc, node))
    .map((event) => ({
      event,
      steps: stepsFrom(doc, event.id, 'next', new Set([event.id])),
    }))
    .filter((handler) => handler.steps.length > 0)
  // Element events in Explorer order (then the order events are listed
  // in), then the server's, A to Z by RemoteEvent.
  const handlerOrder = (event: GraphNode) =>
    event.element !== null ? order.get(event.element)! : Infinity
  const handlers = withSteps
    .filter(({ event }) => event.kind !== 'Start')
    .sort(
      (a, b) =>
        handlerOrder(a.event) - handlerOrder(b.event) ||
        kindOrder.indexOf(a.event.kind) - kindOrder.indexOf(b.event.kind) ||
        remoteOf(a.event).localeCompare(remoteOf(b.event)),
    )
  // Top to bottom as they sit on the graph, then left to right.
  const starts = withSteps
    .filter(({ event }) => event.kind === 'Start')
    .sort((a, b) => a.event.at.y - b.event.at.y || a.event.at.x - b.event.at.x)
  // Elements with hover or press looks (model/states.ts), in Explorer
  // order.
  const styled = [...order.keys()].filter(
    (id) => id !== doc.rootId && looksOf(doc.nodes[id]) !== null,
  )
  if (handlers.length === 0 && starts.length === 0 && styled.length === 0) {
    return null
  }

  // Every graph node that will be written, with the value nodes wired
  // into them, and which of them use each element and each variable.
  const written: GraphNode[] = [...handlers, ...starts].flatMap(
    ({ event, steps }) => [event, ...stepNodes(steps)],
  )
  const feeding = (node: GraphNode) =>
    [...valueSources(graph, node.id)].map((id) => graph.nodes[id])
  const everything = [...new Set([...written, ...written.flatMap(feeding)])]
  const elementUsers = new Map<NodeId, GraphNodeId[]>()
  const variableUsers = new Map<VariableId, GraphNodeId[]>()
  const addTo = <K>(map: Map<K, GraphNodeId[]>, key: K, id: GraphNodeId) =>
    map.set(key, [...(map.get(key) ?? []), id])
  const remoteUsers = new Map<string, GraphNodeId[]>()
  for (const node of everything) {
    if (node.element !== null) addTo(elementUsers, node.element, node.id)
    const variable = variableOf(graph, node)
    if (variable) addTo(variableUsers, variable.id, node.id)
    if (usesRemote(node.kind)) addTo(remoteUsers, remoteOf(node), node.id)
  }
  const remotes = [...remoteUsers.keys()].sort()
  // The animations played, in the order they were made, with the Play
  // nodes that play each; the elements they move need locals too.
  const animationUsers = new Map<string, GraphNodeId[]>()
  for (const node of written) {
    const id = node.kind === 'PlayAnimation' ? settingsOf(node).animation : null
    if (id) addTo(animationUsers, id, node.id)
  }
  const animations = Object.values(doc.animations ?? {}).filter((a) =>
    animationUsers.has(a.id),
  )
  for (const animation of animations) {
    for (const element of animatedElements(doc, animation)) {
      for (const id of animationUsers.get(animation.id)!) {
        addTo(elementUsers, element, id)
      }
    }
  }
  // An element with looks needs its local too (no graph node uses it).
  for (const id of styled) {
    if (!elementUsers.has(id)) elementUsers.set(id, [])
  }

  // Names the script itself uses, so no element's variable takes them.
  const used = new Set([
    'gui',
    'script',
    'game',
    'task',
    'tween',
    'TweenService',
    'ReplicatedStorage',
    'playAnimation',
    'addLooks',
  ])
  const lines: { text: string; from: GraphNodeId[] }[] = []
  const write = (from: GraphNodeId[], ...texts: string[]) => {
    for (const text of texts) lines.push({ text, from })
  }
  write([], ...HEADER, '')
  // TweenService, if any action tweens or any element has looks: a
  // Roblox service, fetched once.
  const tweens = written.filter((node) => node.kind === 'Tween')
  if (tweens.length > 0 || styled.length > 0 || animations.length > 0) {
    write(
      tweens.map((node) => node.id),
      'local TweenService = game:GetService("TweenService")',
    )
  }
  // ReplicatedStorage, where RemoteEvents live (shared with the server).
  if (remotes.length > 0) {
    write(
      [...remoteUsers.values()].flat(),
      'local ReplicatedStorage = game:GetService("ReplicatedStorage")',
    )
  }
  write([], 'local gui = script.Parent', '')

  // A local for every element used, in Explorer order.
  const elementNames = new Map<NodeId, string>()
  for (const id of [...elementUsers.keys()].sort(
    (a, b) => order.get(a)! - order.get(b)!,
  )) {
    const name = luauIdentifier(doc.nodes[id].name, used, 'element')
    elementNames.set(id, name)
    const { path, ambiguous } = elementPath(doc, id)
    const from = elementUsers.get(id)!
    if (ambiguous) write(from, ...AMBIGUOUS_NOTE)
    write(from, `local ${name} = ${path}`)
  }

  // A local for every RemoteEvent used, A to Z. WaitForChild waits for it
  // to arrive from the server, as the game loads.
  const remoteNames = new Map<string, string>()
  if (remotes.length > 0) {
    write(
      [],
      '',
      '-- RemoteEvents in ReplicatedStorage, shared with the server',
    )
  }
  for (const remote of remotes) {
    const name = luauIdentifier(remote, used, 'remote')
    remoteNames.set(remote, name)
    write(
      remoteUsers.get(remote)!,
      `local ${name} = ReplicatedStorage:WaitForChild(${luauString(remote)})`,
    )
  }

  // A local for every variable used, in the order they were made. They
  // sit outside the handlers, so every handler shares them and they keep
  // their values between presses.
  const variableNames = new Map<VariableId, string>()
  const variables = Object.values(graph.variables ?? {}).filter((v) =>
    variableUsers.has(v.id),
  )
  if (variables.length > 0) write([], '')
  for (const variable of variables) {
    const name = luauIdentifier(variable.name, used, 'value')
    variableNames.set(variable.id, name)
    write(
      variableUsers.get(variable.id)!,
      `local ${name} = ${constant(variable.initial)}`,
    )
  }

  // Hover and press looks: the helper once, then one call per element.
  if (styled.length > 0) {
    write([], '', ...LOOKS_HELPER)
    for (const id of styled) {
      const node = doc.nodes[id]
      const looks = looksOf(node)!
      write([], '', `addLooks(${elementNames.get(id)}, {`)
      for (const look of ['normal', 'hover', 'pressed'] as const) {
        const props = looks[look]
        if (!props) continue
        const fields = Object.entries(props).map(
          ([name, value]) =>
            `${name} = ${logicValue(name as LogicPropertyName, value as LogicValue)}`,
        )
        write([], `\t${look} = { ${fields.join(', ')} },`)
      }
      write([], `}, ${num(stateSeconds(node))})`)
    }
  }

  // Animations: the helper once, then each animation as a table of its
  // tracks and keyframes.
  const animationNames = new Map<string, string>()
  if (animations.length > 0) write([], '', ...ANIMATION_HELPER)
  for (const animation of animations) {
    const from = animationUsers.get(animation.id)!
    // "SlideIn" gives slideInAnimation; "Animation1" stays animation1.
    const base = /animation$/i.test(animation.name)
      ? animation.name
      : `${animation.name} Animation`
    const name = luauIdentifier(base, used, 'animation')
    animationNames.set(animation.id, name)
    const tracks = playableTracks(doc, animation)
    const length = animationLength({ ...animation, tracks })
    write([], '')
    write(
      from,
      `-- ${luauString(animation.name)}`,
      `local ${name} = {`,
      // A loop with no length would spin without pause, so it doesn't.
      `\tloop = ${animation.loop && length > 0},`,
      `\tlength = ${num(length)},`,
      '\trun = 0,',
      '\ttracks = {',
    )
    for (const track of tracks) {
      write(
        from,
        '\t\t{',
        `\t\t\telement = ${elementNames.get(track.element)},`,
        `\t\t\tproperty = ${luauString(track.property)},`,
        '\t\t\tkeys = {',
        ...track.keyframes.map(
          (key) =>
            `\t\t\t\t{ time = ${num(key.time)}, value = ${logicValue(track.property, key.value)}, style = Enum.EasingStyle.${key.easingStyle}, direction = Enum.EasingDirection.${key.easingDirection} },`,
        ),
        '\t\t\t},',
        '\t\t},',
      )
    }
    write(from, '\t},', '}')
  }

  // A value as Luau: what's wired into pin `pin` of `node`, or the value
  // typed into the node.
  const expression = (node: GraphNode, pin: string): string => {
    const source = valueSource(graph, node.id, pin)
    if (source) return valueCode(source)
    const s = settingsOf(node)
    if (node.kind === 'Compare') return num(pin === 'a' ? s.a : s.b)
    const type = variableOf(graph, node)?.type ?? 'number'
    return constant(valueOfType(type, s.value))
  }
  const valueCode = (node: GraphNode): string => {
    if (node.kind === 'GetVariable') {
      return variableNames.get(variableOf(graph, node)!.id)!
    }
    if (node.kind === 'GetProperty') {
      return `${elementOf(node)}.${settingsOf(node).property}`
    }
    const { operator } = settingsOf(node)
    return `${expression(node, 'a')} ${operator} ${expression(node, 'b')}`
  }
  // The titles of the comment boxes an event sits in, as Luau comments,
  // so the script keeps the graph's notes ("-- Shop open/close").
  const commentTitles = (event: GraphNode) =>
    Object.values(graph.comments ?? {})
      .filter((comment) => inComment(comment, event))
      .map((comment) => comment.title.replace(/\s+/g, ' ').trim())
      .filter((title) => title !== '')
      .map((title) => `-- ${title}`)
  const elementOf = (node: GraphNode) =>
    node.element === null ? '' : elementNames.get(node.element)!

  // The steps, one tab in per level (a handler's body is one in).
  const writeSteps = (steps: Step[], depth: number) => {
    const tab = '\t'.repeat(depth)
    for (const { node, branch } of steps) {
      const from = [node.id, ...valueSources(graph, node.id)]
      if (branch) {
        // if … then … else … end. With nothing to do when it's true, the
        // condition is turned round instead of leaving an empty "then".
        const condition = expression(node, 'condition')
        if (branch.yes.length > 0) {
          write(from, `${tab}if ${condition} then`)
          writeSteps(branch.yes, depth + 1)
          if (branch.no.length > 0) {
            write([node.id], `${tab}else`)
            writeSteps(branch.no, depth + 1)
          }
        } else {
          write(from, `${tab}if ${negate(condition)} then`)
          writeSteps(branch.no, depth + 1)
        }
        write([node.id], `${tab}end`)
      } else if (node.kind === 'SetVariable') {
        const name = variableNames.get(variableOf(graph, node)!.id)!
        const mode = setModeOf(graph, node)
        const line =
          mode === 'toggle'
            ? `${name} = not ${name}`
            : mode === 'change'
              ? `${name} += ${expression(node, 'value')}`
              : `${name} = ${expression(node, 'value')}`
        write(from, tab + line)
      } else {
        // (Tell the server works on its RemoteEvent, not an element.)
        const subject =
          node.kind === 'FireServer'
            ? remoteNames.get(remoteOf(node))!
            : node.kind === 'PlayAnimation'
              ? animationNames.get(settingsOf(node).animation!)!
              : elementOf(node)
        const code = ACTIONS[node.kind]!(node, subject)
        write(from, ...code.map((line) => tab + line))
      }
    }
  }

  for (const { event, steps } of handlers) {
    const { signal, when, parameters = '', guard } = EVENTS[event.kind]!
    // What fires it: an element, or (the server's) a RemoteEvent.
    const fromServer = event.kind === 'OnClientEvent'
    const name = fromServer
      ? remoteOf(event)
      : doc.nodes[event.element!].name.replace(/\n/g, ' ')
    const subject = fromServer
      ? remoteNames.get(remoteOf(event))!
      : elementOf(event)
    write([], '')
    write([event.id], ...commentTitles(event))
    write(
      [event.id],
      `-- When ${when(name)}`,
      `${subject}.${signal}:Connect(function(${parameters})`,
    )
    if (guard) write([event.id], `\t${guard}`)
    writeSteps(steps, 1)
    write([event.id], 'end)')
  }

  // "When the UI starts": straight in the script, not in a handler, so it
  // runs once as the script starts. Last, after every handler is
  // connected, so a Wait in it can't hold them up.
  for (const { event, steps } of starts) {
    write([], '')
    write([event.id], ...commentTitles(event), '-- When the UI starts')
    writeSteps(steps, 0)
  }
  return {
    source: lines.map((line) => line.text).join('\n') + '\n',
    lines: lines.map((line) => line.from),
    remotes,
  }
}

// The comment at the top of the script.
export const HEADER = [
  "-- Made with Udimo from this ScreenGui's logic graph, hover and press",
  '-- looks and animations. To change what it does, edit them in Udimo and',
  '-- export again: changes made here are replaced by the next export.',
]

// The helper that gives an element its hover and press looks: it keeps
// track of whether the mouse is over it and whether it's held down, and
// tweens to the look that fits (pressed wins over hover, hover over
// normal). Written once, used by every element with looks.
const LOOKS_HELPER = [
  '-- Hover and press looks: each element tweens to the look that fits as',
  '-- the mouse moves onto it, off it, presses it and lets go.',
  'local function addLooks(element, looks, seconds)',
  '\tlocal info = TweenInfo.new(seconds, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)',
  '\tlocal hovered, pressed = false, false',
  '\tlocal function update()',
  '\t\tlocal look = (pressed and looks.pressed) or (hovered and looks.hover) or looks.normal',
  '\t\tTweenService:Create(element, info, look):Play()',
  '\tend',
  '\telement.MouseEnter:Connect(function()',
  '\t\thovered = true',
  '\t\tupdate()',
  '\tend)',
  '\telement.MouseLeave:Connect(function()',
  '\t\thovered = false',
  '\t\tpressed = false',
  '\t\tupdate()',
  '\tend)',
  '\tif looks.pressed then',
  '\t\telement.MouseButton1Down:Connect(function()',
  '\t\t\tpressed = true',
  '\t\t\tupdate()',
  '\t\tend)',
  '\t\telement.MouseButton1Up:Connect(function()',
  '\t\t\tpressed = false',
  '\t\t\tupdate()',
  '\t\tend)',
  '\tend',
  'end',
]

// The helper that plays an animation: every track at once, each in its
// own thread (task.spawn), tweening from keyframe to keyframe and waiting
// for each tween to finish. `run` counts plays, so playing it again stops
// the older run at its next keyframe instead of both fighting.
const ANIMATION_HELPER = [
  '-- Animations: each track tweens its property from keyframe to keyframe,',
  '-- all tracks at once. Playing one again starts it over (the run it',
  '-- replaces stops at its next keyframe).',
  'local function playAnimation(animation)',
  '\tanimation.run += 1',
  '\tlocal run = animation.run',
  '\tfor _, track in ipairs(animation.tracks) do',
  '\t\ttask.spawn(function()',
  '\t\t\trepeat',
  '\t\t\t\tlocal elapsed = 0',
  '\t\t\t\tfor _, key in ipairs(track.keys) do',
  '\t\t\t\t\tif animation.run ~= run then',
  '\t\t\t\t\t\treturn',
  '\t\t\t\t\tend',
  '\t\t\t\t\tlocal info = TweenInfo.new(key.time - elapsed, key.style, key.direction)',
  '\t\t\t\t\tlocal tween = TweenService:Create(track.element, info, { [track.property] = key.value })',
  '\t\t\t\t\ttween:Play()',
  '\t\t\t\t\ttween.Completed:Wait()',
  '\t\t\t\t\telapsed = key.time',
  '\t\t\t\tend',
  '\t\t\t\tif animation.loop then',
  '\t\t\t\t\ttask.wait(animation.length - elapsed)',
  '\t\t\t\tend',
  '\t\t\tuntil not animation.loop or animation.run ~= run',
  '\t\tend)',
  '\tend',
  'end',
]

// A variable's value as Luau.
const constant = (value: number | boolean) =>
  typeof value === 'boolean' ? String(value) : num(value)

// "not x", with brackets round anything longer than a name.
const negate = (condition: string) =>
  /^[A-Za-z_][A-Za-z0-9_]*$/.test(condition)
    ? `not ${condition}`
    : `not (${condition})`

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
  if (isValueNode(node)) {
    return 'its value isn’t wired into anything that runs yet'
  }
  return isEvent(node)
    ? 'nothing happens after it yet; wire an action after it'
    : 'no event leads to it yet; wire one to it'
}
