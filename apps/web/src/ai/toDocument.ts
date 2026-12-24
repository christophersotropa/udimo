import { hexToColor3 } from '../lib/color.ts'
import { createId } from '../lib/ids.ts'
import { createEmptyDocument } from '../model/document.ts'
import { closestWeight } from '../model/fonts.ts'
import { checkDocument, ProjectFileError } from '../model/project.ts'
import type {
  Modifiers,
  NodeId,
  Props,
  UDim,
  UDim2,
  UiDocument,
  UiNode,
} from '../model/types.ts'
import { type AiElement, aiDesignSchema } from './design.ts'

// Turns the AI's answer (design.ts) into an Udimo document. Plain
// TypeScript, no React.
//
// The answer is data we didn't write, so it's treated like a file someone
// opens: checked first, and refused with a readable message if it can't be
// used. A number that's only out of range (a text size of 140) is brought
// back into range instead: no reason to throw away a whole design.

export class AiDesignError extends Error {}

/** More than any real screen needs, few enough to keep the canvas quick. */
export const MAX_ELEMENTS = 300
const MAX_NAME = 50
const MAX_TEXT = 2000

/** Reads the AI's answer (parsed JSON) as a new document. */
export function designToDocument(answer: unknown): UiDocument {
  const parsed = aiDesignSchema.safeParse(answer)
  if (!parsed.success) {
    throw new AiDesignError('The AI’s answer isn’t a design Udimo can read.')
  }
  const { name, elements } = parsed.data
  if (elements.length === 0) throw new AiDesignError('The design is empty.')
  if (elements.length > MAX_ELEMENTS) {
    throw new AiDesignError(
      `The design has ${elements.length} elements. The most is ${MAX_ELEMENTS}.`,
    )
  }

  const doc = createEmptyDocument()
  const root = doc.nodes[doc.rootId]
  root.name = cleanName(name, 'ScreenGui')

  // The AI's ids ("title") become Udimo's own, so two generated designs
  // never clash. A Map, not an object: these keys are someone else's text.
  const ids = new Map<string, NodeId>()
  for (const { id } of elements) {
    if (ids.has(id)) {
      throw new AiDesignError(`Two elements share the id "${id}".`)
    }
    ids.set(id, createId())
  }

  const nodeOf = (each: AiElement): UiNode => {
    const parentId = each.parent === null ? doc.rootId : ids.get(each.parent)
    if (!parentId) {
      throw new AiDesignError(`"${each.name}" is inside a missing element.`)
    }
    const modifiers = readModifiers(each)
    return {
      id: ids.get(each.id)!,
      className: each.class,
      name: cleanName(each.name, each.class),
      parentId,
      children: [],
      props: readProps(each),
      ...(Object.keys(modifiers).length > 0 && { modifiers }),
    }
  }
  // Two passes: a child may be listed before its parent.
  const nodes = elements.map(nodeOf)
  for (const node of nodes) doc.nodes[node.id] = node
  for (const node of nodes) {
    const siblings = doc.nodes[node.parentId!].children
    // Layouts sort by LayoutOrder, so it follows the order in the list.
    node.props.LayoutOrder = siblings.length
    siblings.push(node.id)
  }

  // The same check a project file goes through. It also catches loops (A
  // inside B inside A), which leave elements hanging off nothing.
  try {
    return checkDocument(doc)
  } catch (error) {
    if (error instanceof ProjectFileError) {
      throw new AiDesignError('The design’s elements don’t fit together.', {
        cause: error,
      })
    }
    throw error
  }
}

function readProps(each: AiElement): Props {
  const props: Props = {
    Position: readUDim2(each.position),
    Size: readUDim2(each.size),
    AnchorPoint: {
      x: clamp(each.anchor.x, 0, 1),
      y: clamp(each.anchor.y, 0, 1),
    },
  }
  if (each.background) {
    props.BackgroundColor3 = hexToColor3(each.background.color)
    props.BackgroundTransparency = clamp(each.background.transparency, 0, 1)
  } else {
    props.BackgroundTransparency = 1
  }

  if (isTextClass(each)) {
    // Without this, Roblox's default ("Label", "Button") would show.
    props.Text = each.text?.content.slice(0, MAX_TEXT) ?? ''
    if (each.text) {
      const { font, weight, color, size, alignX, alignY, wrapped } = each.text
      props.TextColor3 = hexToColor3(color)
      props.TextSize = Math.round(clamp(size, 1, 100))
      props.FontFace = { family: font, weight: closestWeight(font, weight) }
      props.TextXAlignment = alignX
      props.TextYAlignment = alignY
      props.TextWrapped = wrapped
      if (each.class === 'TextBox' && each.text.placeholder !== null) {
        props.PlaceholderText = each.text.placeholder.slice(0, MAX_TEXT)
      }
    }
  }

  if (each.class === 'ScrollingFrame') {
    // The canvas grows with the contents, so nothing is out of reach.
    const direction = each.scroll ?? 'Y'
    props.ScrollingDirection = direction
    props.AutomaticCanvasSize = direction
    props.CanvasSize = { xs: 0, xo: 0, ys: 0, yo: 0 }
    props.ScrollBarThickness = 6
  }
  return props
}

function readModifiers(each: AiElement): Modifiers {
  const modifiers: Modifiers = {}
  if (each.corner) {
    modifiers.UICorner = {
      CornerRadius: {
        s: clamp(each.corner.scale, 0, 1),
        o: clamp(each.corner.pixels, 0, 1000),
      },
    }
  }
  if (each.outline) {
    modifiers.UIStroke = {
      Color: hexToColor3(each.outline.color),
      Thickness: clamp(each.outline.thickness, 0, 100),
      ApplyStrokeMode: each.outline.around === 'text' ? 'Contextual' : 'Border',
    }
  }
  if (each.gradient) {
    modifiers.UIGradient = {
      Color: [
        { time: 0, color: hexToColor3(each.gradient.from) },
        { time: 1, color: hexToColor3(each.gradient.to) },
      ],
      Rotation: clamp(each.gradient.rotation, -360, 360),
    }
  }
  if (each.padding) {
    modifiers.UIPadding = {
      PaddingTop: pixels(each.padding.top),
      PaddingBottom: pixels(each.padding.bottom),
      PaddingLeft: pixels(each.padding.left),
      PaddingRight: pixels(each.padding.right),
    }
  }
  // Zero or less has no shape: leave the element's own size alone.
  if (each.aspectRatio !== null && each.aspectRatio > 0) {
    modifiers.UIAspectRatioConstraint = {
      AspectRatio: clamp(each.aspectRatio, 0.01, 100),
    }
  }
  if (each.layout?.kind === 'list') {
    modifiers.UIListLayout = {
      FillDirection: each.layout.direction,
      Padding: pixels(each.layout.gap),
      HorizontalAlignment: each.layout.horizontal,
      VerticalAlignment: each.layout.vertical,
    }
  }
  if (each.layout?.kind === 'grid') {
    const gap = clamp(each.layout.gap, 0, 1000)
    modifiers.UIGridLayout = {
      CellSize: readUDim2(each.layout.cell),
      CellPadding: { xs: 0, xo: gap, ys: 0, yo: gap },
      HorizontalAlignment: each.layout.horizontal,
      VerticalAlignment: each.layout.vertical,
    }
  }
  return modifiers
}

function isTextClass(each: AiElement): boolean {
  return (
    each.class === 'TextLabel' ||
    each.class === 'TextButton' ||
    each.class === 'TextBox'
  )
}

/** A name on one line, not too long, never blank. */
function cleanName(name: string, fallback: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) || fallback
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function pixels(value: number): UDim {
  return { s: 0, o: clamp(value, 0, 1000) }
}

function readUDim2({ xs, xo, ys, yo }: UDim2): UDim2 {
  return {
    xs: clamp(xs, -10, 10),
    xo: Math.round(clamp(xo, -10000, 10000)),
    ys: clamp(ys, -10, 10),
    yo: Math.round(clamp(yo, -10000, 10000)),
  }
}
