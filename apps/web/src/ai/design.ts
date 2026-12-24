import { z } from 'zod'
import {
  enumNames,
  FILL_DIRECTION,
  FONT_WEIGHT,
  HORIZONTAL_ALIGNMENT,
  TEXT_X_ALIGNMENT,
  TEXT_Y_ALIGNMENT,
  VERTICAL_ALIGNMENT,
} from '../model/enums.ts'
import { FONT_IDS } from '../model/fonts.ts'

// The format the AI answers in: a simpler cousin of UiDocument. Plain
// TypeScript, no React, and nothing here talks to the AI.
//
// Why not ask for a UiDocument? Claude can be held to a schema (a
// description of the JSON it must send back), but the schema can't be
// recursive, so no elements inside elements inside elements. Here the
// design is a flat list and each element names its parent. It's also
// shorter ("#ff8000" instead of three fractions), and the AI pays by length.
//
// Zod turns one description into three things: the JSON Schema sent to the
// AI, the check run on its answer, and the TypeScript types below.
//
// Two rules keep the schema valid for Claude:
//  - every field is required, and one that doesn't apply is null
//  - no limits on numbers here: toDocument.ts brings them into range
//
// The descriptions are read by the AI, so they're part of the prompt.

const color = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .describe('Hex color, like #2a3757')

const udim2 = z
  .object({ xs: z.number(), xo: z.number(), ys: z.number(), yo: z.number() })
  .describe(
    'Roblox UDim2: xs and ys are Scale (a fraction of the parent, 0 to 1), xo and yo are Offset (pixels)',
  )

/** The classes the AI may use: all of Udimo's, minus the ScreenGui itself. */
export const AI_CLASSES = [
  'Frame',
  'TextLabel',
  'TextButton',
  'TextBox',
  'ImageLabel',
  'ImageButton',
  'ScrollingFrame',
  'CanvasGroup',
] as const

const listLayout = z.object({
  kind: z.literal('list'),
  direction: z.enum(enumNames(FILL_DIRECTION)),
  gap: z.number().describe('Pixels between children'),
  horizontal: z.enum(enumNames(HORIZONTAL_ALIGNMENT)),
  vertical: z.enum(enumNames(VERTICAL_ALIGNMENT)),
})

const gridLayout = z.object({
  kind: z.literal('grid'),
  cell: udim2.describe('The size of every child, as a UDim2'),
  gap: z.number().describe('Pixels between cells'),
  horizontal: z.enum(enumNames(HORIZONTAL_ALIGNMENT)),
  vertical: z.enum(enumNames(VERTICAL_ALIGNMENT)),
})

const element = z.object({
  id: z.string().describe('Short and unique in this design, like "title"'),
  parent: z
    .string()
    .nullable()
    .describe('The id of the element this sits inside, or null for the screen'),
  class: z.enum(AI_CLASSES),
  name: z
    .string()
    .describe('PascalCase, different from its siblings, like "BuyButton"'),
  position: udim2.describe(
    'UDim2 of the anchor point. Ignored when the parent has a layout',
  ),
  size: udim2,
  anchor: z
    .object({ x: z.number(), y: z.number() })
    .describe('AnchorPoint, 0 to 1: 0.5, 0.5 is the center of the element'),
  background: z
    .object({
      color,
      transparency: z.number().describe('0 is solid, 1 is invisible'),
    })
    .nullable()
    .describe('null for no background'),
  corner: z
    .object({ scale: z.number(), pixels: z.number() })
    .nullable()
    .describe('Corner radius. Scale 0.5 makes a pill or a circle'),
  outline: z
    .object({
      color,
      thickness: z.number().describe('Pixels'),
      around: z.enum(['box', 'text']),
    })
    .nullable(),
  gradient: z
    .object({
      from: color,
      to: color,
      rotation: z.number().describe('Degrees: 0 left to right, 90 downwards'),
    })
    .nullable()
    .describe(
      'Multiplies the background and text colors, so use it on white ones',
    ),
  padding: z
    .object({
      top: z.number(),
      bottom: z.number(),
      left: z.number(),
      right: z.number(),
    })
    .nullable()
    .describe('Pixels between the edges and the contents'),
  aspectRatio: z
    .number()
    .nullable()
    .describe('Width divided by height, to keep a shape at any size'),
  layout: z
    .union([listLayout, gridLayout])
    .nullable()
    .describe('Places the children, in the order they are listed'),
  scroll: z
    .enum(['X', 'Y'])
    .nullable()
    .describe('ScrollingFrame only: which way it scrolls'),
  text: z
    .object({
      content: z.string(),
      placeholder: z
        .string()
        .nullable()
        .describe('TextBox only: the hint shown while it is empty'),
      color,
      size: z.number().describe('Pixels, 1 to 100'),
      font: z.enum(FONT_IDS),
      weight: z.enum(enumNames(FONT_WEIGHT)),
      alignX: z.enum(enumNames(TEXT_X_ALIGNMENT)),
      alignY: z.enum(enumNames(TEXT_Y_ALIGNMENT)),
      wrapped: z.boolean(),
    })
    .nullable()
    .describe('TextLabel, TextButton and TextBox only'),
})

export const aiDesignSchema = z.object({
  name: z.string().describe('PascalCase name for the screen, like "ShopGui"'),
  elements: z
    .array(element)
    .describe('Every element. Siblings are listed back to front'),
})

export type AiDesign = z.infer<typeof aiDesignSchema>
export type AiElement = AiDesign['elements'][number]
