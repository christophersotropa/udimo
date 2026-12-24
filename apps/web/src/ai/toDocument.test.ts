import { describe, expect, it } from 'vitest'
import { documentToRbxmx } from '../export/rbxmx.ts'
import { hexToColor3 } from '../lib/color.ts'
import type { UiDocument, UiNode } from '../model/types.ts'
import { exportWarnings } from '../model/warnings.ts'
import type { AiElement } from './design.ts'
import { testElement, testShop, testText } from './testDesign.ts'
import { AiDesignError, designToDocument, MAX_ELEMENTS } from './toDocument.ts'

function named(doc: UiDocument, name: string): UiNode {
  const node = Object.values(doc.nodes).find((each) => each.name === name)
  if (!node) throw new Error(`No element called ${name}`)
  return node
}
const childNames = (doc: UiDocument, id: string) =>
  doc.nodes[id].children.map((child) => doc.nodes[child].name)

/** The one element of a design made of just that element. */
function convert(changes: Partial<AiElement>): UiNode {
  const doc = designToDocument({
    name: 'Test',
    elements: [testElement('only', changes)],
  })
  return named(doc, 'only')
}

describe('designToDocument', () => {
  it('builds the tree from the flat list', () => {
    const doc = designToDocument(testShop())
    expect(doc.nodes[doc.rootId].name).toBe('ShopGui')
    expect(childNames(doc, doc.rootId)).toEqual(['Window'])
    expect(childNames(doc, named(doc, 'Window').id)).toEqual(['Title', 'Items'])
    expect(childNames(doc, named(doc, 'Items').id)).toEqual(['Sword', 'Shield'])
  })

  it('accepts a child listed before its parent', () => {
    const doc = designToDocument({
      name: 'Test',
      elements: [testElement('child', { parent: 'box' }), testElement('box')],
    })
    expect(childNames(doc, named(doc, 'box').id)).toEqual(['child'])
  })

  it('gives elements new ids each time', () => {
    const first = designToDocument(testShop())
    const second = designToDocument(testShop())
    expect(first.nodes).not.toHaveProperty('window')
    expect(named(first, 'Window').id).not.toBe(named(second, 'Window').id)
  })

  it('makes a design that exports with no warnings', () => {
    const doc = designToDocument(testShop())
    expect(documentToRbxmx(doc)).toContain('<roblox')
    const warnings = exportWarnings(doc).filter(
      (warning) => warning.level === 'warning',
    )
    expect(warnings).toEqual([])
  })

  it('reads looks as properties and modifiers', () => {
    const window = named(designToDocument(testShop()), 'Window')
    expect(window.props.BackgroundColor3).toEqual(hexToColor3('#2a3757'))
    expect(window.modifiers).toEqual({
      UICorner: { CornerRadius: { s: 0, o: 16 } },
      UIStroke: {
        Color: hexToColor3('#ffcd46'),
        Thickness: 3,
        ApplyStrokeMode: 'Border',
      },
    })
  })

  it('makes an element with no background see-through', () => {
    expect(convert({ background: null }).props.BackgroundTransparency).toBe(1)
  })

  it('keeps children of a layout in the order they were listed', () => {
    const doc = designToDocument(testShop())
    expect(named(doc, 'Sword').props.LayoutOrder).toBe(0)
    expect(named(doc, 'Shield').props.LayoutOrder).toBe(1)
  })

  it('lets a ScrollingFrame reach all its contents', () => {
    const { props } = convert({ class: 'ScrollingFrame', scroll: null })
    expect(props.AutomaticCanvasSize).toBe('Y')
    expect(props.ScrollingDirection).toBe('Y')
  })

  it('leaves a text element with no text empty, not "Button"', () => {
    expect(convert({ class: 'TextButton' }).props.Text).toBe('')
  })

  it('ignores text on an element that can’t show it', () => {
    expect(convert({ text: testText('Hi') }).props).not.toHaveProperty('Text')
  })

  it('brings numbers back into range', () => {
    const { props, modifiers } = convert({
      class: 'TextLabel',
      background: { color: '#000000', transparency: 3 },
      corner: { scale: -1, pixels: -5 },
      aspectRatio: 0,
      text: testText('Big', { size: 140.5, weight: 'Bold' }),
    })
    expect(props.BackgroundTransparency).toBe(1)
    expect(props.TextSize).toBe(100)
    // Fredoka One only comes in Regular.
    expect(props.FontFace).toEqual({ family: 'FredokaOne', weight: 'Regular' })
    expect(modifiers).toEqual({ UICorner: { CornerRadius: { s: 0, o: 0 } } })
  })

  it('names a nameless element after its class', () => {
    const doc = designToDocument({
      name: ' ',
      elements: [testElement('only', { name: '\n' })],
    })
    expect(doc.nodes[doc.rootId].name).toBe('ScreenGui')
    expect(childNames(doc, doc.rootId)).toEqual(['Frame'])
  })
})

describe('designs that can’t be used', () => {
  const elements = (...list: AiElement[]) => ({ name: 'Test', elements: list })

  it.each<[string, unknown]>([
    ['nothing', null],
    ['the wrong shape', { name: 'Test', elements: [{ id: 'a' }] }],
    ['no elements', elements()],
    ['a repeated id', elements(testElement('a'), testElement('a'))],
    ['a missing parent', elements(testElement('a', { parent: 'gone' }))],
    [
      'a parent id that objects have',
      elements(testElement('a', { parent: '__proto__' })),
    ],
    ['an element inside itself', elements(testElement('a', { parent: 'a' }))],
    [
      'a loop',
      elements(
        testElement('a', { parent: 'b' }),
        testElement('b', { parent: 'a' }),
      ),
    ],
    [
      'an unknown class',
      elements(testElement('a', { class: 'LocalScript' as never })),
    ],
    [
      'a broken color',
      elements(
        testElement('a', { background: { color: 'red', transparency: 0 } }),
      ),
    ],
    [
      'too many elements',
      elements(
        ...Array.from({ length: MAX_ELEMENTS + 1 }, (_, i) =>
          testElement(`e${i}`),
        ),
      ),
    ],
  ])('refuses %s', (_what, answer) => {
    expect(() => designToDocument(answer)).toThrow(AiDesignError)
  })
})
