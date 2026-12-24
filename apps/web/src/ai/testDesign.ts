import type { AiDesign, AiElement } from './design.ts'

// Example answers for the tests, in the AI's format.

/** An element with everything optional left out (null). */
export function testElement(
  id: string,
  changes: Partial<AiElement> = {},
): AiElement {
  return {
    id,
    parent: null,
    class: 'Frame',
    name: id,
    position: { xs: 0, xo: 0, ys: 0, yo: 0 },
    size: { xs: 0, xo: 100, ys: 0, yo: 100 },
    anchor: { x: 0, y: 0 },
    background: { color: '#ffffff', transparency: 0 },
    corner: null,
    outline: null,
    gradient: null,
    padding: null,
    aspectRatio: null,
    layout: null,
    scroll: null,
    text: null,
    ...changes,
  }
}

export function testText(
  content: string,
  changes: Partial<NonNullable<AiElement['text']>> = {},
): NonNullable<AiElement['text']> {
  return {
    content,
    placeholder: null,
    color: '#ffffff',
    size: 24,
    font: 'FredokaOne',
    weight: 'Regular',
    alignX: 'Center',
    alignY: 'Center',
    wrapped: false,
    ...changes,
  }
}

/** A small shop: a centered window with a title and a scrolling grid. */
export function testShop(): AiDesign {
  return {
    name: 'ShopGui',
    elements: [
      testElement('window', {
        name: 'Window',
        position: { xs: 0.5, xo: 0, ys: 0.5, yo: 0 },
        size: { xs: 0, xo: 600, ys: 0, yo: 300 },
        anchor: { x: 0.5, y: 0.5 },
        background: { color: '#2a3757', transparency: 0 },
        corner: { scale: 0, pixels: 16 },
        outline: { color: '#ffcd46', thickness: 3, around: 'box' },
      }),
      testElement('title', {
        parent: 'window',
        class: 'TextLabel',
        name: 'Title',
        size: { xs: 1, xo: 0, ys: 0, yo: 50 },
        background: null,
        text: testText('Shop', { size: 36 }),
      }),
      testElement('items', {
        parent: 'window',
        class: 'ScrollingFrame',
        name: 'Items',
        position: { xs: 0, xo: 0, ys: 0, yo: 60 },
        size: { xs: 1, xo: 0, ys: 1, yo: -60 },
        background: null,
        padding: { top: 10, bottom: 10, left: 20, right: 20 },
        layout: {
          kind: 'grid',
          cell: { xs: 0, xo: 120, ys: 0, yo: 140 },
          gap: 12,
          horizontal: 'Left',
          vertical: 'Top',
        },
        scroll: 'Y',
      }),
      testElement('sword', { parent: 'items', name: 'Sword' }),
      testElement('shield', { parent: 'items', name: 'Shield' }),
    ],
  }
}
