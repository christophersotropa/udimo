import { describe, expect, it } from 'vitest'
import {
  canConnect,
  canTarget,
  chainFrom,
  elementChoices,
  elementProblem,
  kindFits,
  type LogicGraph,
  settingsProblem,
  lostReferences,
  searchGraphKinds,
} from './graph.ts'
import { chain, shopDocument, withLogic } from './testGraphs.ts'

describe('chainFrom', () => {
  it('follows the wires from an event, in order', () => {
    const graph = chain(
      ['Activated', 'a'],
      ['Show', 'b'],
      ['Hide', 'c'],
      ['ToggleVisible', 'd'],
    )
    expect(chainFrom(graph, 'g1').map((node) => node.id)).toEqual([
      'g2',
      'g3',
      'g4',
    ])
  })

  it('is empty for an event with nothing after it', () => {
    expect(chainFrom(chain(['Activated', 'a']), 'g1')).toEqual([])
  })

  it('stops where the wires loop back', () => {
    const graph: LogicGraph = chain(
      ['Activated', 'a'],
      ['Show', 'b'],
      ['Hide', 'c'],
    )
    graph.wires.push({ id: 'loop', from: 'g3', to: 'g2' })
    expect(chainFrom(graph, 'g1').map((node) => node.id)).toEqual(['g2', 'g3'])
  })
})

describe('canTarget', () => {
  const { doc, shop, buy } = shopDocument()
  const pressed = chain(['Activated', null]).nodes.g1
  const show = chain(['Show', null]).nodes.g1

  it('lets a press event point only at buttons', () => {
    expect(canTarget(doc, pressed, buy)).toBe(true)
    expect(canTarget(doc, pressed, shop)).toBe(false)
  })

  it('lets an action point at any element, but not the ScreenGui', () => {
    expect(canTarget(doc, show, shop)).toBe(true)
    expect(canTarget(doc, show, doc.rootId)).toBe(false)
  })

  it('refuses no element, or one that is gone', () => {
    expect(canTarget(doc, show, null)).toBe(false)
    expect(canTarget(doc, show, 'deleted')).toBe(false)
  })
})

describe('canConnect', () => {
  // When pressed → Show → Hide, and a lone Toggle.
  const graph = (): LogicGraph => {
    const g = chain(['Activated', null], ['Show', null], ['Hide', null])
    g.nodes.lone = {
      id: 'lone',
      kind: 'ToggleVisible',
      at: { x: 0, y: 0 },
      element: null,
    }
    return g
  }

  it('allows a wire into an action, even from a node already wired', () => {
    expect(canConnect(graph(), 'g3', 'lone')).toBe(true)
    expect(canConnect(graph(), 'g1', 'lone')).toBe(true) // replaces g1 → g2
  })

  it('refuses a wire into an event, or to itself', () => {
    expect(canConnect(graph(), 'lone', 'g1')).toBe(false)
    expect(canConnect(graph(), 'g2', 'g2')).toBe(false)
  })

  it('refuses a wire that would make a loop', () => {
    expect(canConnect(graph(), 'g3', 'g2')).toBe(false)
  })

  it('refuses graph nodes that aren’t there', () => {
    expect(canConnect(graph(), 'g1', 'gone')).toBe(false)
  })
})

describe('searchGraphKinds', () => {
  it('lists everything, events first', () => {
    const kinds = searchGraphKinds('')
    expect(kinds.slice(0, 3)).toEqual(['Activated', 'MouseEnter', 'MouseLeave'])
    expect(kinds).toHaveLength(10)
  })

  it('matches titles, hints and Roblox names', () => {
    expect(searchGraphKinds('press')).toEqual(['Activated'])
    expect(searchGraphKinds('clicked')).toEqual(['Activated'])
    expect(searchGraphKinds('mouseenter')).toEqual(['MouseEnter'])
  })

  it('lists only actions after a wire', () => {
    expect(searchGraphKinds('', true)).toEqual([
      'Show',
      'Hide',
      'ToggleVisible',
      'SetText',
      'SetProperty',
      'Tween',
      'Wait',
    ])
  })

  it('lists only the kinds that can use a dropped element', () => {
    const { doc, shop } = shopDocument()
    const kinds = searchGraphKinds('', false, (kind) =>
      kindFits(doc, kind, shop),
    )
    // A Frame can't be pressed, but can be hovered, shown or hidden.
    expect(kinds).not.toContain('Activated')
    expect(kinds).toContain('MouseEnter')
    expect(kinds).toContain('Show')
  })
})

describe('elementProblem', () => {
  it('is null for a usable element', () => {
    const { doc, buy } = shopDocument()
    const graph = chain(['Activated', buy])
    expect(elementProblem(doc, graph.nodes.g1)).toBeNull()
  })

  it('says when there’s no element, it was deleted, or it can’t be used', () => {
    const { doc, shop } = shopDocument()
    const graph = chain(
      ['Show', null],
      ['Hide', 'deleted'],
      ['Activated', shop],
    )
    expect(elementProblem(doc, graph.nodes.g1)).toBe('none')
    expect(elementProblem(doc, graph.nodes.g2)).toBe('deleted')
    expect(elementProblem(doc, graph.nodes.g3)).toBe('unsuitable')
  })
})

describe('elementChoices', () => {
  it('lists what a kind can use, in Explorer order', () => {
    const { doc, shop, buy, window } = shopDocument()
    expect(elementChoices(doc, 'Show')).toEqual([shop, buy, window])
    expect(elementChoices(doc, 'Activated')).toEqual([buy])
  })

  it('matches names and classes', () => {
    const { doc, shop, window } = shopDocument()
    expect(elementChoices(doc, 'Show', 'shop')).toEqual([shop, window])
    expect(elementChoices(doc, 'Show', 'shop win')).toEqual([window])
    expect(elementChoices(doc, 'Show', 'textbutton')).toHaveLength(1)
  })
})

describe('lostReferences', () => {
  it('finds graph nodes whose element an edit took away', () => {
    const { doc, store, shop, buy, window } = shopDocument()
    const before = withLogic(
      doc,
      chain(['Activated', buy], ['Show', window], ['Hide', shop]),
    )
    store.getState().loadDocument(before)
    store.getState().deleteNode(shop) // and BuyButton inside it
    const after = store.getState().document
    expect(lostReferences(before, after).map((node) => node.id)).toEqual([
      'g1',
      'g3',
    ])
    // Undoing brings them back: nothing is lost going that way.
    expect(lostReferences(after, before)).toEqual([])
  })
})

describe('the new action kinds', () => {
  it('fit the elements they need', () => {
    const { doc, shop, buy } = shopDocument()
    // Set text takes a text element; Wait takes none at all.
    expect(kindFits(doc, 'SetText', buy)).toBe(true)
    expect(kindFits(doc, 'SetText', shop)).toBe(false)
    expect(kindFits(doc, 'Wait', shop)).toBe(false)
    expect(elementChoices(doc, 'SetText')).toEqual([buy])
  })

  it('treat Wait as needing no element', () => {
    const { doc } = shopDocument()
    const graph = chain(['Wait', null])
    expect(elementProblem(doc, graph.nodes.g1)).toBeNull()
  })

  it('need a property their element has', () => {
    const { doc, shop, buy } = shopDocument()
    const graph = chain(['Tween', shop], ['SetProperty', shop], ['Tween', buy])
    expect(settingsProblem(doc, graph.nodes.g1)).toBe(
      'it has no property picked yet',
    )
    graph.nodes.g2.settings = { property: 'TextColor3' }
    expect(settingsProblem(doc, graph.nodes.g2)).toBe(
      'a Frame has no TextColor3',
    )
    graph.nodes.g3.settings = { property: 'TextColor3' }
    expect(settingsProblem(doc, graph.nodes.g3)).toBeNull()
  })
})
