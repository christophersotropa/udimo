import { describe, expect, it } from 'vitest'
import { createBuilder, px, rgb, scale } from '../app/templates/builder.ts'
import { TEMPLATES } from '../app/templates/index.ts'
import { createEmptyDocument } from '../model/document.ts'
import { designPreview, type PreviewShape } from './designPreview.ts'

// A 480 × 270 window in the middle of the screen, with a title and a
// hidden frame inside.
function windowDocument() {
  const { root, add, corner, modify, document } = createBuilder('TestGui')
  const shell = add(root, 'Frame', 'Window', {
    AnchorPoint: { x: 0.5, y: 0.5 },
    Position: scale(0.5, 0.5),
    Size: px(480, 270),
    BackgroundColor3: rgb(10, 20, 30),
  })
  corner(shell, 24)
  modify(shell, 'UIStroke', { Color: rgb(255, 0, 0), Thickness: 6 })
  add(shell, 'TextLabel', 'Title', {
    Size: scale(1, 0.5),
    BackgroundTransparency: 1,
    Text: 'Hello',
    TextSize: 30,
  })
  add(shell, 'Frame', 'Hidden', { Size: px(10, 10), Visible: false })
  return document()
}

describe('designPreview', () => {
  it('is empty for an empty design', () => {
    expect(designPreview(createEmptyDocument())).toEqual([])
  })

  it('zooms in on a small window, leaving a margin', () => {
    const [shell] = designPreview(windowDocument())
    // The window is 16:9 like the picture, so it fills all but the margins.
    expect(shell.left).toBeCloseTo(8)
    expect(shell.top).toBeCloseTo(8)
    expect(shell.width).toBeCloseTo(84)
    expect(shell.height).toBeCloseTo(84)
    expect(shell.background).toBe('rgb(10 20 30 / 1)')
  })

  it('gives lengths as fractions of the picture’s width', () => {
    const [shell] = designPreview(windowDocument())
    // The picture shows 480 / 0.84 screen pixels across.
    const across = 480 / 0.84
    expect(shell.radius).toBeCloseTo(24 / across)
    expect(shell.outline?.width).toBeCloseTo(6 / across)
    expect(shell.children[0].text?.size).toBeCloseTo(30 / across)
  })

  it('places children inside their parent, and skips hidden ones', () => {
    const [shell] = designPreview(windowDocument())
    expect(shell.children).toHaveLength(1)
    const [title] = shell.children
    expect(title).toMatchObject({ left: 0, top: 0, width: 100, height: 50 })
    // A see-through label has no background, only its text.
    expect(title.background).toBeNull()
    expect(title.text?.content).toBe('Hello')
  })

  it('shows a design that covers the screen whole', () => {
    const { root, add, document } = createBuilder('WideGui')
    add(root, 'Frame', 'Bar', { Size: scale(1, 0, 0, 108) })
    const [bar] = designPreview(document())
    expect(bar).toMatchObject({ left: 0, top: 0, width: 100 })
    expect(bar.height).toBeCloseTo(10)
  })

  it.each(TEMPLATES)('draws every element of $name', (template) => {
    const doc = template.make()
    const count = (shapes: PreviewShape[]): number =>
      shapes.reduce((sum, shape) => sum + 1 + count(shape.children), 0)
    const shapes = designPreview(doc)
    expect(count(shapes)).toBeGreaterThan(10)
    for (const shape of shapes) {
      expect(Number.isFinite(shape.left + shape.top + shape.width)).toBe(true)
    }
  })
})
