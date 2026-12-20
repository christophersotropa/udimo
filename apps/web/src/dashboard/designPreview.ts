import { color3ToCss } from '../lib/color.ts'
import { gradientCss } from '../lib/gradient.ts'
import { richTextPlain } from '../lib/richText.ts'
import { isImageClass, isTextClass } from '../model/classes.ts'
import { resolveProps } from '../model/defaults.ts'
import { FONT_WEIGHT } from '../model/enums.ts'
import { FONTS, resolveFontFace } from '../model/fonts.ts'
import {
  type Box,
  cornerRadiusPixels,
  drawnScale,
  visualBox,
} from '../model/layout.ts'
import { resolveModifier } from '../model/modifiers.ts'
import { SCREEN, type ScreenSize } from '../model/screen.ts'
import type { NodeId, UiDocument } from '../model/types.ts'

// A small picture of a design for a dashboard card, worked out from the
// document itself: every element becomes a box with a colour, rounded
// corners, an outline and maybe some text. The editor isn't needed, so a
// template can be shown before anyone has opened it.
//
// It's a sketch, not the canvas: images are a plain tint and text is never
// measured. Plain TypeScript, no React (DesignPreview.tsx draws the result),
// so tests can check it (designPreview.test.ts).
//
// Sizes come in two kinds, so the picture scales with its card:
// - a shape's place is in percent of its parent shape (or of the picture),
// - lengths (corners, outlines, text) are fractions of the picture's width.

export interface PreviewText {
  content: string
  color: string
  size: number
  family: string
  weight: number
  italic: boolean
  alignX: 'Left' | 'Center' | 'Right'
  alignY: 'Top' | 'Center' | 'Bottom'
  wrapped: boolean
}

export interface PreviewShape {
  id: NodeId
  left: number
  top: number
  width: number
  height: number
  /** A CSS background (a colour or a gradient), or null for none. */
  background: string | null
  radius: number
  outline: { width: number; color: string } | null
  /** Degrees, clockwise. */
  rotation: number
  /** Children are cut off at this shape's edges. */
  clips: boolean
  zIndex: number
  text: PreviewText | null
  children: PreviewShape[]
}

/** The picture's shape: as wide as a game screen is to its height. */
const ASPECT = SCREEN.width / SCREEN.height
/** Space left around the design, as a fraction of the picture. */
const MARGIN = 0.08
/** Zoom in only when the design fits in this much of the screen. */
const ZOOM_UNDER = 0.7
/** The fill that stands in for an image. */
const IMAGE_TINT = 'rgb(255 255 255 / 0.14)'

/**
 * The shapes that draw `doc`. A small window gets zoomed in on, so it fills
 * the picture; a design that covers the screen is shown whole.
 */
export function designPreview(
  doc: UiDocument,
  screen: ScreenSize = SCREEN,
): PreviewShape[] {
  const frame = frameFor(doc, screen)
  const shapesIn = (parentId: NodeId, parent: Box): PreviewShape[] => {
    if (parent.width <= 0 || parent.height <= 0) return []
    const shapes: PreviewShape[] = []
    for (const id of doc.nodes[parentId].children) {
      const node = doc.nodes[id]
      const p = resolveProps(node)
      if (!p.Visible) continue
      const box = visualBox(doc, id, screen)
      // Lengths are in the element's own pixels: UIScale draws them bigger.
      const k = drawnScale(doc, id, screen) / frame.width

      let background: string | null = null
      const gradient = resolveModifier(node, 'UIGradient')
      if (gradient) {
        background = gradientCss(
          p.BackgroundColor3,
          p.BackgroundTransparency,
          gradient,
        )
      } else if (p.BackgroundTransparency < 1) {
        background = color3ToCss(p.BackgroundColor3, p.BackgroundTransparency)
      } else if (isImageClass(node.className) && p.ImageTransparency < 1) {
        background = IMAGE_TINT
      }

      const isText = isTextClass(node.className)
      const stroke = resolveModifier(node, 'UIStroke')
      const outlined =
        stroke !== null &&
        stroke.Thickness > 0 &&
        stroke.Transparency < 1 &&
        // On text, Contextual outlines the letters, not the box.
        !(isText && stroke.ApplyStrokeMode === 'Contextual')

      const content = isText
        ? p.RichText
          ? richTextPlain(p.Text)
          : p.Text
        : ''
      const face = resolveFontFace(p.FontFace)
      // TextScaled fills the box: guessed from its height and from how many
      // letters share its width (a letter is about half as wide as tall).
      const textPixels = p.TextScaled
        ? Math.min(
            100,
            box.height * 0.8,
            box.width / (0.55 * Math.max(1, content.length)),
          ) / frame.width
        : p.TextSize * k

      shapes.push({
        id,
        left: ((box.x - parent.x) / parent.width) * 100,
        top: ((box.y - parent.y) / parent.height) * 100,
        width: (box.width / parent.width) * 100,
        height: (box.height / parent.height) * 100,
        background,
        radius: cornerRadiusPixels(doc, id, screen) * k,
        outline:
          outlined && stroke
            ? {
                width: stroke.Thickness * k,
                color: color3ToCss(stroke.Color, stroke.Transparency),
              }
            : null,
        rotation: p.Rotation,
        clips: p.ClipsDescendants,
        zIndex: p.ZIndex,
        text:
          content.trim() && p.TextTransparency < 1
            ? {
                content,
                color: color3ToCss(p.TextColor3, p.TextTransparency),
                size: textPixels,
                family: FONTS[face.family].css,
                weight: FONT_WEIGHT[face.weight],
                italic: face.style === 'Italic',
                alignX: p.TextXAlignment,
                alignY: p.TextYAlignment,
                wrapped: p.TextWrapped,
              }
            : null,
        children: shapesIn(id, box),
      })
    }
    return shapes
  }
  return shapesIn(doc.rootId, frame)
}

// The part of the screen the picture shows: the box around everything at
// the top of the design, with a margin, widened or heightened to the
// picture's shape. A design that needs most of the screen gets all of it.
function frameFor(doc: UiDocument, screen: ScreenSize): Box {
  const whole = { x: 0, y: 0, width: screen.width, height: screen.height }
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const id of doc.nodes[doc.rootId].children) {
    if (!resolveProps(doc.nodes[id]).Visible) continue
    const box = visualBox(doc, id, screen)
    // Only the part on screen counts.
    left = Math.min(left, Math.max(0, box.x))
    top = Math.min(top, Math.max(0, box.y))
    right = Math.max(right, Math.min(screen.width, box.x + box.width))
    bottom = Math.max(bottom, Math.min(screen.height, box.y + box.height))
  }
  if (!(right > left && bottom > top)) return whole

  const grow = 1 / (1 - 2 * MARGIN)
  let width = (right - left) * grow
  let height = (bottom - top) * grow
  if (width / height < ASPECT) width = height * ASPECT
  else height = width / ASPECT
  // Zooming in only a little would just push the design off centre.
  if (width > screen.width * ZOOM_UNDER || height > screen.height * ZOOM_UNDER)
    return whole
  return {
    x: (left + right) / 2 - width / 2,
    y: (top + bottom) / 2 - height / 2,
    width,
    height,
  }
}
