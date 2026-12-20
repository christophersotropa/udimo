import { isValidTimeline } from '../lib/sequence.ts'
import {
  APPLY_STROKE_MODE,
  AUTOMATIC_SIZE,
  EASING_DIRECTION,
  ITEM_LINE_ALIGNMENT,
  UI_FLEX_ALIGNMENT,
  UI_FLEX_MODE,
  EASING_STYLE,
  SCROLLING_DIRECTION,
  FILL_DIRECTION,
  FONT_STYLE,
  FONT_WEIGHT,
  HORIZONTAL_ALIGNMENT,
  SCALE_TYPE,
  SORT_ORDER,
  TEXT_TRUNCATE,
  TEXT_X_ALIGNMENT,
  TEXT_Y_ALIGNMENT,
  VERTICAL_ALIGNMENT,
} from './enums.ts'
import { FONTS } from './fonts.ts'
import {
  COMMENT_COLORS,
  COMPARE_OPERATORS,
  connectionOf,
  type GraphComment,
  GRAPH_NODE_KINDS,
  type GraphNode,
  type GraphNodeId,
  isFlowWire,
  type LogicGraph,
  type LogicVariable,
  type NodeSettings,
  SET_MODES,
  type Wire,
  wireFits,
} from './graph.ts'
import {
  isLogicProperty,
  isValueOf,
  LOGIC_PROPERTIES,
  type LogicPropertyName,
} from './logicProperties.ts'
import { STATE_PROPERTIES, type StateProperty } from './states.ts'
import { isSafeImageDataUrl, withUsedImagesOnly } from './previewImages.ts'
import type {
  AnimationTrack,
  Keyframe,
  UiAnimation,
  ElementStates,
  StateProps,
  ClassName,
  ModifierClass,
  ModifierProps,
  Modifiers,
  NodeId,
  PreviewImage,
  Props,
  UiDocument,
  UiNode,
} from './types.ts'

// Udimo's own project file: the document as JSON, plus a label and a version
// number. Plain TypeScript, no React. Autosave uses the same format.
//
// Opening a file means trusting data we didn't write: it may be from an older
// Udimo, edited by hand, cut short, or not a project at all. So parseProject
// checks everything before the editor sees it, and throws a ProjectFileError
// with a readable message if something is wrong.

const FORMAT = 'udimo'
// Bump this when the document shape changes in a way old files don't follow,
// and teach parseProject to upgrade the old version.
export const PROJECT_VERSION = 1

export class ProjectFileError extends Error {}

function fail(message: string): never {
  throw new ProjectFileError(message)
}

export function serializeProject(doc: UiDocument): string {
  // The 2 adds line breaks and indentation, so the file is readable. Only
  // the preview pictures still in use are saved.
  return JSON.stringify(
    {
      format: FORMAT,
      version: PROJECT_VERSION,
      document: withUsedImagesOnly(doc),
    },
    null,
    2,
  )
}

export function parseProject(text: string): UiDocument {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    fail('This file is not valid JSON.')
  }
  if (!isRecord(data) || data.format !== FORMAT) {
    fail('This is not an Udimo project file.')
  }
  if (typeof data.version !== 'number' || data.version < 1) {
    fail('This project file has no valid version number.')
  }
  if (data.version > PROJECT_VERSION) {
    fail('This project was saved by a newer version of Udimo.')
  }
  return readDocument(data.document)
}

// ---------- Checking the document ----------

// A plain object like { a: 1 } (not an array, not null).
type JsonRecord = Record<string, unknown>
function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) // no NaN/Infinity
}

// Every class Udimo knows. A Record<ClassName, true> (not a plain list) makes
// TypeScript complain here if a class is ever added to ClassName but not here.
const KNOWN_CLASSES: Record<ClassName, true> = {
  ScreenGui: true,
  Frame: true,
  TextLabel: true,
  TextButton: true,
  TextBox: true,
  ImageLabel: true,
  ImageButton: true,
  ScrollingFrame: true,
  CanvasGroup: true,
}

const isUDim2 = (v: unknown) =>
  isRecord(v) &&
  isNumber(v.xs) &&
  isNumber(v.xo) &&
  isNumber(v.ys) &&
  isNumber(v.yo)
const isVector2 = (v: unknown) => isRecord(v) && isNumber(v.x) && isNumber(v.y)
// A size limit per axis: a number of pixels, or null for no limit.
const isLimit = (v: unknown) => v === null || (isNumber(v) && v >= 0)
const isSizeLimit = (v: unknown) => isRecord(v) && isLimit(v.x) && isLimit(v.y)
const isNonNegativeVector2 = (v: unknown) =>
  isVector2(v) && (v as { x: number }).x >= 0 && (v as { y: number }).y >= 0
const isRect = (v: unknown) =>
  isRecord(v) &&
  isNumber(v.minX) &&
  isNumber(v.minY) &&
  isNumber(v.maxX) &&
  isNumber(v.maxY)
const isColor3 = (v: unknown) =>
  isRecord(v) && [v.r, v.g, v.b].every((c) => isNumber(c) && c >= 0 && c <= 1)
const isBoolean = (v: unknown) => typeof v === 'boolean'
const isString = (v: unknown) => typeof v === 'string'
const isUDim = (v: unknown) => isRecord(v) && isNumber(v.s) && isNumber(v.o)
// A ColorSequence or NumberSequence: a list of keypoints with valid times.
const isSequence = (isKeypoint: (k: JsonRecord) => boolean) => (v: unknown) =>
  Array.isArray(v) &&
  v.every((k) => isRecord(k) && isNumber(k.time) && isKeypoint(k)) &&
  isValidTimeline(v as { time: number }[])
const isColorSequence = isSequence((k) => isColor3(k.color))
const isNumberSequence = isSequence((k) => isNumber(k.value))
const isPositive = (v: unknown) => isNumber(v) && v > 0
const isNonNegative = (v: unknown) => isNumber(v) && v >= 0
const isWholeNumber = (v: unknown) => isNumber(v) && Number.isInteger(v)
// A whole text size, which Roblox keeps between 1 and 100.
const isTextSize = (v: unknown) =>
  isNumber(v) && Number.isInteger(v) && v >= 1 && v <= 100
// One of an enum's names, like "Vertical".
const isOneOf = (table: Record<string, number>) => (v: unknown) =>
  typeof v === 'string' && Object.hasOwn(table, v)
// A font Udimo knows, with a Roblox weight, and (if given) a style. A
// weight the font doesn't have is fine: it's drawn as the closest one.
const isFontFace = (v: unknown) =>
  isRecord(v) &&
  typeof v.family === 'string' &&
  Object.hasOwn(FONTS, v.family) &&
  isOneOf(FONT_WEIGHT)(v.weight) &&
  (v.style === undefined || isOneOf(FONT_STYLE)(v.style))

type Check = (value: unknown) => boolean

// One check per modifier property; TypeScript insists on every one.
// Exported for the .rbxmx importer (import/toDocument.ts), which holds
// imported values to the same rules as project files.
export const MODIFIER_CHECKS: {
  [K in ModifierClass]: Record<keyof ModifierProps[K], Check>
} = {
  UICorner: { CornerRadius: isUDim },
  UIStroke: {
    Color: isColor3,
    Thickness: isNumber,
    Transparency: isNumber,
    ApplyStrokeMode: isOneOf(APPLY_STROKE_MODE),
  },
  UIGradient: {
    Color: isColorSequence,
    Transparency: isNumberSequence,
    Rotation: isNumber,
  },
  UIPadding: {
    PaddingTop: isUDim,
    PaddingBottom: isUDim,
    PaddingLeft: isUDim,
    PaddingRight: isUDim,
  },
  UIAspectRatioConstraint: { AspectRatio: isPositive },
  UIScale: { Scale: isPositive },
  UISizeConstraint: { MinSize: isNonNegativeVector2, MaxSize: isSizeLimit },
  UITextSizeConstraint: { MinTextSize: isTextSize, MaxTextSize: isTextSize },
  UIListLayout: {
    FillDirection: isOneOf(FILL_DIRECTION),
    HorizontalAlignment: isOneOf(HORIZONTAL_ALIGNMENT),
    VerticalAlignment: isOneOf(VERTICAL_ALIGNMENT),
    SortOrder: isOneOf(SORT_ORDER),
    Padding: isUDim,
    HorizontalFlex: isOneOf(UI_FLEX_ALIGNMENT),
    VerticalFlex: isOneOf(UI_FLEX_ALIGNMENT),
    Wraps: isBoolean,
    ItemLineAlignment: isOneOf(ITEM_LINE_ALIGNMENT),
  },
  UIGridLayout: {
    CellSize: isUDim2,
    CellPadding: isUDim2,
    FillDirection: isOneOf(FILL_DIRECTION),
    FillDirectionMaxCells: isWholeNumber,
    HorizontalAlignment: isOneOf(HORIZONTAL_ALIGNMENT),
    VerticalAlignment: isOneOf(VERTICAL_ALIGNMENT),
    SortOrder: isOneOf(SORT_ORDER),
  },
  UIPageLayout: {
    FillDirection: isOneOf(FILL_DIRECTION),
    HorizontalAlignment: isOneOf(HORIZONTAL_ALIGNMENT),
    VerticalAlignment: isOneOf(VERTICAL_ALIGNMENT),
    SortOrder: isOneOf(SORT_ORDER),
    Padding: isUDim,
    Animated: isBoolean,
    TweenTime: isPositive,
    EasingStyle: isOneOf(EASING_STYLE),
    EasingDirection: isOneOf(EASING_DIRECTION),
    Circular: isBoolean,
    ScrollWheelInputEnabled: isBoolean,
    TouchInputEnabled: isBoolean,
    GamepadInputEnabled: isBoolean,
  },
  UIFlexItem: {
    FlexMode: isOneOf(UI_FLEX_MODE),
    GrowRatio: isNonNegative,
    ShrinkRatio: isNonNegative,
    ItemLineAlignment: isOneOf(ITEM_LINE_ALIGNMENT),
  },
}

// One check per property. The type makes TypeScript insist on a check for
// every property in Props, so a new property can't be forgotten here.
// Exported for the .rbxmx importer, like MODIFIER_CHECKS.
export const PROP_CHECKS: Record<keyof Props, (value: unknown) => boolean> = {
  Size: isUDim2,
  Position: isUDim2,
  AnchorPoint: isVector2,
  BackgroundColor3: isColor3,
  BackgroundTransparency: isNumber,
  Visible: isBoolean,
  ZIndex: isNumber,
  LayoutOrder: isNumber,
  Rotation: isNumber,
  ClipsDescendants: isBoolean,
  BorderSizePixel: (v: unknown) => isNumber(v) && v >= 0,
  BorderColor3: isColor3,
  Text: isString,
  FontFace: isFontFace,
  TextColor3: isColor3,
  TextSize: isNumber,
  TextScaled: isBoolean,
  TextWrapped: isBoolean,
  TextXAlignment: isOneOf(TEXT_X_ALIGNMENT),
  TextYAlignment: isOneOf(TEXT_Y_ALIGNMENT),
  TextTransparency: isNumber,
  RichText: isBoolean,
  TextTruncate: isOneOf(TEXT_TRUNCATE),
  // Roblox keeps LineHeight between 1 and 3.
  LineHeight: (v: unknown) => isNumber(v) && v >= 1 && v <= 3,
  AutoButtonColor: isBoolean,
  PlaceholderText: isString,
  PlaceholderColor3: isColor3,
  ClearTextOnFocus: isBoolean,
  Image: isString,
  ImageColor3: isColor3,
  ImageTransparency: isNumber,
  ScaleType: isOneOf(SCALE_TYPE),
  TileSize: isUDim2,
  SliceCenter: isRect,
  SliceScale: (v: unknown) => isNumber(v) && v >= 0,
  CanvasSize: isUDim2,
  ScrollBarThickness: isNumber,
  AutomaticCanvasSize: isOneOf(AUTOMATIC_SIZE),
  ScrollingDirection: isOneOf(SCROLLING_DIRECTION),
  ScrollBarImageColor3: isColor3,
  ScrollBarImageTransparency: isNumber,
  GroupTransparency: isNumber,
  GroupColor3: isColor3,
  AutomaticSize: isOneOf(AUTOMATIC_SIZE),
}

// Ids become keys of the `nodes` object. A key like "__proto__" would change
// how that object behaves instead of adding an entry (a trick called
// prototype pollution), so only simple ids are accepted.
function isSafeId(id: string): boolean {
  return /^[\w-]{1,100}$/.test(id) && !(id in Object.prototype)
}

function readProps(value: unknown, name: string): Props {
  if (!isRecord(value)) fail(`"${name}" has no properties.`)
  const props: JsonRecord = {}
  for (const [key, propValue] of Object.entries(value)) {
    // Properties this version doesn't know (maybe from a newer file) are
    // skipped, so the rest of the project still opens.
    if (!Object.hasOwn(PROP_CHECKS, key)) continue
    if (!PROP_CHECKS[key as keyof Props](propValue)) {
      fail(`"${name}" has an invalid ${key}.`)
    }
    props[key] = propValue
  }
  return props as Props
}

// Like readProps, for each modifier. Modifiers or properties this version
// doesn't know are skipped. Returns undefined when there are none.
function readModifiers(value: unknown, name: string): Modifiers | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) fail(`"${name}" has invalid modifiers.`)
  const modifiers: Record<string, JsonRecord> = {}
  for (const [modifier, raw] of Object.entries(value)) {
    if (!Object.hasOwn(MODIFIER_CHECKS, modifier)) continue
    if (!isRecord(raw)) fail(`"${name}" has an invalid ${modifier}.`)
    const checks: Record<string, Check> =
      MODIFIER_CHECKS[modifier as ModifierClass]
    const props: JsonRecord = {}
    for (const [key, propValue] of Object.entries(raw)) {
      if (!Object.hasOwn(checks, key)) continue
      if (!checks[key](propValue)) {
        fail(`"${name}" has an invalid ${modifier} ${key}.`)
      }
      props[key] = propValue
    }
    modifiers[modifier] = props
  }
  return Object.keys(modifiers).length > 0
    ? (modifiers as Modifiers)
    : undefined
}

// Builds a fresh node from only the fields Udimo uses.
function readNode(id: string, value: unknown): UiNode {
  if (!isSafeId(id)) fail('The project contains an invalid element id.')
  if (!isRecord(value) || value.id !== id) {
    fail('The project contains a broken element.')
  }
  const { className, name, parentId, children, locked, previewImage } = value
  if (typeof name !== 'string') fail('An element has no name.')
  if (
    typeof className !== 'string' ||
    !Object.hasOwn(KNOWN_CLASSES, className)
  ) {
    fail(`"${name}" has an unknown class: ${String(className)}.`)
  }
  if (parentId !== null && typeof parentId !== 'string') {
    fail(`"${name}" has an invalid parent.`)
  }
  if (!Array.isArray(children) || !children.every(isString)) {
    fail(`"${name}" has an invalid list of children.`)
  }
  if (locked !== undefined && typeof locked !== 'boolean') {
    fail(`"${name}" has an invalid locked flag.`)
  }
  if (previewImage !== undefined && !isImageKey(previewImage)) {
    fail(`"${name}" has an invalid preview image.`)
  }

  const node: UiNode = {
    id,
    className: className as ClassName,
    name,
    parentId,
    children: [...children],
    props: readProps(value.props, name),
  }
  const modifiers = readModifiers(value.modifiers, name)
  if (modifiers) node.modifiers = modifiers
  const states = readStates(value.states, name)
  if (states) node.states = states
  if (locked) node.locked = true
  if (previewImage !== undefined) node.previewImage = previewImage
  return node
}

// An element's hover and press looks (ElementStates), each checked like a
// property. A property a look can't change (maybe from a newer Udimo) is
// skipped. undefined when there are none.
function readStates(value: unknown, name: string): ElementStates | undefined {
  if (value === undefined) return undefined
  const broken = () => fail(`"${name}" has broken hover or press looks.`)
  if (!isRecord(value)) broken()
  const v = value as JsonRecord
  const states: ElementStates = {}
  for (const which of ['hover', 'pressed'] as const) {
    if (v[which] === undefined) continue
    if (!isRecord(v[which])) broken()
    const look: StateProps = {}
    for (const [key, raw] of Object.entries(v[which] as JsonRecord)) {
      if (!(STATE_PROPERTIES as readonly string[]).includes(key)) continue
      if (!isValueOf(key as StateProperty, raw)) broken()
      Object.assign(look, { [key]: raw })
    }
    states[which] = look
  }
  if (v.seconds !== undefined) {
    if (!isNonNegative(v.seconds)) broken()
    states.seconds = v.seconds as number
  }
  return states
}

// A preview picture's key: letters, digits, - and _ only.
function isImageKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value)
}

// The preview pictures (see UiNode.previewImage), each checked: a sensible
// name and size, and a picture written out in the file, never a link.
function readImages(
  value: unknown,
  known?: Record<string, PreviewImage>,
): Record<string, PreviewImage> {
  if (value === undefined) return {}
  if (!isRecord(value)) fail('The project has a broken list of images.')
  const images: Record<string, PreviewImage> = {}
  for (const [key, raw] of Object.entries(value)) {
    // Already checked (see checkDocument): a picture is long, so it isn't
    // read through again.
    if (known && Object.hasOwn(known, key) && known[key] === raw) {
      images[key] = known[key]
      continue
    }
    const ok =
      isImageKey(key) &&
      isRecord(raw) &&
      typeof raw.name === 'string' &&
      raw.name.length <= 255 &&
      typeof raw.dataUrl === 'string' &&
      isSafeImageDataUrl(raw.dataUrl) &&
      isPositive(raw.width) &&
      isPositive(raw.height)
    if (!ok) fail('The project has an image that can’t be read.')
    images[key] = {
      name: raw.name as string,
      dataUrl: raw.dataUrl as string,
      width: raw.width as number,
      height: raw.height as number,
    }
  }
  return images
}

// A graph node's settings (NodeSettings), each checked; anything the wrong
// shape fails the file. A property this version doesn't know (maybe from
// a newer Udimo) is dropped with its value, so the node asks for one.
function readNodeSettings(value: unknown): NodeSettings | undefined {
  if (value === undefined) return undefined
  const broken = () => fail('The logic graph has a broken node.')
  if (!isRecord(value)) broken()
  const v = value as JsonRecord
  const settings: NodeSettings = {}
  if (v.text !== undefined) {
    if (!isString(v.text)) broken()
    settings.text = v.text as string
  }
  if (v.property !== undefined && v.property !== null) {
    if (!isString(v.property)) broken()
    const property = v.property as string
    if (isLogicProperty(property)) {
      settings.property = property
      if (v.value !== undefined) {
        if (!isValueOf(property, v.value)) broken()
        settings.value = v.value as NodeSettings['value']
      }
    }
  } else if (v.value !== undefined) {
    // Set variable's value: a number or a true/false.
    if (!isNumber(v.value) && !isBoolean(v.value)) broken()
    settings.value = v.value as number | boolean
  }
  if (v.operator !== undefined) {
    if (!COMPARE_OPERATORS.includes(v.operator as never)) broken()
    settings.operator = v.operator as NodeSettings['operator']
  }
  for (const side of ['a', 'b'] as const) {
    if (v[side] === undefined) continue
    if (!isNumber(v[side])) broken()
    settings[side] = v[side] as number
  }
  if (v.variable !== undefined) {
    if (v.variable !== null && !isString(v.variable)) broken()
    settings.variable = v.variable as string | null
  }
  if (v.animation !== undefined) {
    if (v.animation !== null && !isString(v.animation)) broken()
    settings.animation = v.animation as string | null
  }
  if (v.remote !== undefined) {
    if (!isString(v.remote)) broken()
    settings.remote = v.remote as string
  }
  if (v.mode !== undefined) {
    if (!SET_MODES.includes(v.mode as never)) broken()
    settings.mode = v.mode as NodeSettings['mode']
  }
  if (v.seconds !== undefined) {
    if (!isNonNegative(v.seconds)) broken()
    settings.seconds = v.seconds as number
  }
  if (v.easingStyle !== undefined) {
    if (!isOneOf(EASING_STYLE)(v.easingStyle)) broken()
    settings.easingStyle = v.easingStyle as NodeSettings['easingStyle']
  }
  if (v.easingDirection !== undefined) {
    if (!isOneOf(EASING_DIRECTION)(v.easingDirection)) broken()
    settings.easingDirection =
      v.easingDirection as NodeSettings['easingDirection']
  }
  if (v.waitToFinish !== undefined) {
    if (!isBoolean(v.waitToFinish)) broken()
    settings.waitToFinish = v.waitToFinish as boolean
  }
  return settings
}

// The logic graph (model/graph.ts), checked like the elements. Graph nodes
// of a kind this version doesn't know (maybe from a newer file) are
// skipped with their wires, so the rest still opens. An element that's
// gone just leaves its graph node without one. Returns undefined when
// there's no graph.
function readLogic(
  value: unknown,
  nodes: Record<NodeId, UiNode>,
): LogicGraph | undefined {
  if (value === undefined) return undefined
  if (
    !isRecord(value) ||
    !isRecord(value.nodes) ||
    !Array.isArray(value.wires)
  ) {
    fail('The logic graph can’t be read.')
  }
  const variables = readVariables(value.variables)
  const graphNodes: Record<GraphNodeId, GraphNode> = {}
  const skipped = new Set<string>()
  for (const [id, raw] of Object.entries(value.nodes)) {
    const ok =
      isSafeId(id) &&
      isRecord(raw) &&
      raw.id === id &&
      typeof raw.kind === 'string' &&
      isVector2(raw.at) &&
      (raw.element === null || isString(raw.element))
    if (!ok) fail('The logic graph has a broken node.')
    if (!Object.hasOwn(GRAPH_NODE_KINDS, raw.kind as string)) {
      skipped.add(id)
      continue
    }
    const kind = raw.kind as GraphNode['kind']
    const element = raw.element as string | null
    const at = raw.at as { x: number; y: number }
    graphNodes[id] = {
      id,
      kind,
      at: { x: at.x, y: at.y },
      element:
        element !== null &&
        GRAPH_NODE_KINDS[kind].elements !== 'none' &&
        Object.hasOwn(nodes, element)
          ? element
          : null,
    }
    const settings = readNodeSettings(raw.settings)
    if (settings) {
      // A variable that isn't there (deleted) leaves the node without one.
      if (
        settings.variable &&
        !(variables && Object.hasOwn(variables, settings.variable))
      ) {
        settings.variable = null
      }
      graphNodes[id].settings = settings
    }
  }

  const graph: LogicGraph = { nodes: graphNodes, wires: [] }
  if (variables) graph.variables = variables
  const comments = readComments(value.comments)
  if (comments) graph.comments = comments
  const wireIds = new Set<string>()
  // The flow ways out and value inputs already taken: one wire each.
  const taken = new Set<string>()
  const broken = () => fail('The logic graph has a broken wire.')
  for (const raw of value.wires) {
    if (!isRecord(raw) || !isString(raw.id) || !isSafeId(raw.id)) broken()
    const { id, from, to, fromPin, toPin } = raw as Record<string, unknown>
    if (!isString(from) || !isString(to)) broken()
    if (fromPin !== undefined && !isString(fromPin)) broken()
    if (toPin !== undefined && !isString(toPin)) broken()
    if (skipped.has(from as string) || skipped.has(to as string)) continue
    const wire: Wire = {
      id: id as string,
      from: from as string,
      to: to as string,
    }
    if (fromPin !== undefined) wire.fromPin = fromPin as string
    if (toPin !== undefined) wire.toPin = toPin as string
    // Wires join pins that are there and fit, with one wire per flow way
    // out and per value input.
    const c = connectionOf(wire)
    const slot = isFlowWire(wire)
      ? `out ${c.from} ${c.fromPin}`
      : `in ${c.to} ${c.toPin}`
    if (
      !Object.hasOwn(graphNodes, c.from) ||
      !Object.hasOwn(graphNodes, c.to) ||
      !wireFits(graph, c) ||
      taken.has(slot) ||
      wireIds.has(wire.id)
    ) {
      broken()
    }
    taken.add(slot)
    wireIds.add(wire.id)
    graph.wires.push(wire)
  }
  return graph
}

// The graph's comment boxes (GraphComment), each checked: a title, one of
// the colours, a place and a size. undefined when there are none.
function readComments(
  value: unknown,
): Record<string, GraphComment> | undefined {
  if (value === undefined) return undefined
  const broken = () => fail('The logic graph has a broken comment.')
  if (!isRecord(value)) broken()
  const comments: Record<string, GraphComment> = {}
  for (const [id, raw] of Object.entries(value as JsonRecord)) {
    if (!isSafeId(id) || !isRecord(raw) || raw.id !== id) broken()
    const c = raw as JsonRecord
    const size = c.size as JsonRecord
    const ok =
      isString(c.title) &&
      COMMENT_COLORS.includes(c.color as never) &&
      isVector2(c.at) &&
      isRecord(c.size) &&
      isPositive(size.width) &&
      isPositive(size.height)
    if (!ok) broken()
    const at = c.at as { x: number; y: number }
    comments[id] = {
      id,
      title: c.title as string,
      color: c.color as GraphComment['color'],
      at: { x: at.x, y: at.y },
      size: { width: size.width as number, height: size.height as number },
    }
  }
  return comments
}

// The graph's variables (LogicVariable), each checked: a name, a type,
// and a starting value of that type. undefined when there are none.
function readVariables(
  value: unknown,
): Record<string, LogicVariable> | undefined {
  if (value === undefined) return undefined
  const broken = () => fail('The logic graph has a broken variable.')
  if (!isRecord(value)) broken()
  const variables: Record<string, LogicVariable> = {}
  for (const [id, raw] of Object.entries(value as JsonRecord)) {
    if (!isSafeId(id) || !isRecord(raw) || raw.id !== id) broken()
    const v = raw as JsonRecord
    const ok =
      isString(v.name) &&
      ((v.type === 'number' && isNumber(v.initial)) ||
        (v.type === 'boolean' && isBoolean(v.initial)))
    if (!ok) broken()
    variables[id] = {
      id,
      name: v.name as string,
      type: v.type as LogicVariable['type'],
      initial: v.initial as number | boolean,
    }
  }
  return variables
}

/**
 * Checks a document that didn't come from a file: one built from changes
 * another browser sent (model/changes.ts). The same rules as a project
 * file, and the same ProjectFileError when it breaks them. `knownImages`
 * are pictures that were checked before: one that is the very same object
 * is not checked again.
 */
export function checkDocument(
  value: unknown,
  knownImages?: Record<string, PreviewImage>,
): UiDocument {
  return readDocument(value, knownImages)
}

function readDocument(
  value: unknown,
  knownImages?: Record<string, PreviewImage>,
): UiDocument {
  if (!isRecord(value) || !isRecord(value.nodes) || !isString(value.rootId)) {
    fail('The project has no document in it.')
  }

  const nodes: Record<NodeId, UiNode> = {}
  for (const [id, raw] of Object.entries(value.nodes)) {
    nodes[id] = readNode(id, raw) // readNode rejects unsafe ids first
  }

  const rootId = value.rootId
  const root = nodes[rootId]
  if (!root || root.className !== 'ScreenGui' || root.parentId !== null) {
    fail('The project must start with a ScreenGui.')
  }
  if (root.modifiers) fail('A ScreenGui can’t have modifiers.')

  // Walk the tree from the root. Every child must exist, point back at its
  // parent, and be reached only once. That rules out loops and elements
  // listed in two places.
  const reached = new Set<NodeId>([rootId])
  const queue = [root]
  while (queue.length > 0) {
    const parent = queue.shift()!
    for (const childId of parent.children) {
      const child = Object.hasOwn(nodes, childId) ? nodes[childId] : undefined
      if (!child || child.parentId !== parent.id || reached.has(childId)) {
        fail(`The element tree is broken near "${parent.name}".`)
      }
      if (child.className === 'ScreenGui') {
        fail('A ScreenGui can only be the top of the project.')
      }
      reached.add(childId)
      queue.push(child)
    }
  }
  // Anything not reached hangs off nothing: the file is inconsistent.
  if (reached.size !== Object.keys(nodes).length) {
    fail('The project contains elements outside the tree.')
  }

  // Preview pictures. An element pointing at a picture that isn't there
  // just shows no preview (it's editor-only, nothing to lose).
  const images = readImages(value.images, knownImages)
  for (const node of Object.values(nodes)) {
    if (node.previewImage && !Object.hasOwn(images, node.previewImage)) {
      delete node.previewImage
    }
  }
  const doc: UiDocument = { rootId, nodes }
  if (Object.keys(images).length > 0) doc.images = images
  const logic = readLogic(value.logic, nodes)
  if (logic) doc.logic = logic
  const animations = readAnimations(value.animations, nodes)
  if (animations) doc.animations = animations
  return doc
}

// The keyframe animations (UiAnimation), each checked. A track for an
// element that isn't there, or a property this version can't animate, is
// dropped; anything the wrong shape fails the file. Keyframes are put in
// time order. undefined when there are none.
function readAnimations(
  value: unknown,
  nodes: Record<NodeId, UiNode>,
): Record<string, UiAnimation> | undefined {
  if (value === undefined) return undefined
  const broken = () => fail('An animation can’t be read.')
  if (!isRecord(value)) broken()
  const animations: Record<string, UiAnimation> = {}
  for (const [id, raw] of Object.entries(value as JsonRecord)) {
    if (!isSafeId(id) || !isRecord(raw) || raw.id !== id) broken()
    const a = raw as JsonRecord
    if (!isString(a.name) || !isBoolean(a.loop) || !Array.isArray(a.tracks)) {
      broken()
    }
    const tracks: AnimationTrack[] = []
    for (const rawTrack of a.tracks as unknown[]) {
      if (!isRecord(rawTrack)) broken()
      const t = rawTrack as JsonRecord
      if (
        !isString(t.id) ||
        !isSafeId(t.id) ||
        !isString(t.element) ||
        !isString(t.property) ||
        !Array.isArray(t.keyframes)
      ) {
        broken()
      }
      const property = t.property as string
      const keep =
        Object.hasOwn(nodes, t.element as string) &&
        isLogicProperty(property) &&
        LOGIC_PROPERTIES[property].tween
      const keyframes: Keyframe[] = []
      for (const rawKey of t.keyframes as unknown[]) {
        if (!isRecord(rawKey)) broken()
        const k = rawKey as JsonRecord
        if (
          !isString(k.id) ||
          !isNonNegative(k.time) ||
          !isOneOf(EASING_STYLE)(k.easingStyle) ||
          !isOneOf(EASING_DIRECTION)(k.easingDirection) ||
          (keep && !isValueOf(property as LogicPropertyName, k.value))
        ) {
          broken()
        }
        keyframes.push({
          id: k.id as string,
          time: k.time as number,
          value: k.value as Keyframe['value'],
          easingStyle: k.easingStyle as Keyframe['easingStyle'],
          easingDirection: k.easingDirection as Keyframe['easingDirection'],
        })
      }
      if (!keep) continue
      keyframes.sort((x, y) => x.time - y.time)
      tracks.push({
        id: t.id as string,
        element: t.element as string,
        property: property as LogicPropertyName,
        keyframes,
      })
    }
    animations[id] = {
      id,
      name: a.name as string,
      loop: a.loop as boolean,
      tracks,
    }
  }
  return animations
}
