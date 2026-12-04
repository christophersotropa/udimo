import { describe, expect, it } from 'vitest'
import {
  chain,
  shopDocument,
  together,
  withLogic,
} from '../model/testGraphs.ts'
import { compileLogic, leftOutReason, logicScriptSource } from './logic.ts'

const HEADER = [
  "-- Made with Udimo from this ScreenGui's logic graph. To change what it",
  '-- does, edit the graph in Udimo and export again: changes made here are',
  '-- replaced by the next export.',
  '',
  'local gui = script.Parent',
  '',
]

describe('logicScriptSource', () => {
  it('writes a readable handler for each event', () => {
    const { doc, buy, window } = shopDocument()
    const logic = chain(['Activated', buy], ['Show', window], ['Hide', buy])
    expect(logicScriptSource(withLogic(doc, logic))).toBe(
      [
        ...HEADER,
        'local buyButton = gui:WaitForChild("Shop"):WaitForChild("BuyButton")',
        'local shopWindow = gui:WaitForChild("ShopWindow")',
        '',
        '-- When BuyButton is pressed',
        'buyButton.Activated:Connect(function()',
        '\tshopWindow.Visible = true',
        '\tbuyButton.Visible = false',
        'end)',
        '',
      ].join('\n'),
    )
  })

  it('writes hover events and toggles', () => {
    const { doc, shop, window } = shopDocument()
    const logic = together(
      chain(['MouseLeave', shop], ['ToggleVisible', window]),
      chain(['MouseEnter', shop], ['Show', window]),
    )
    const source = logicScriptSource(withLogic(doc, logic))!
    // Entering is listed before leaving, whatever order they were added in.
    expect(source).toContain(
      [
        '-- When the mouse moves onto Shop',
        'shop.MouseEnter:Connect(function()',
        '\tshopWindow.Visible = true',
        'end)',
        '',
        '-- When the mouse moves off Shop',
        'shop.MouseLeave:Connect(function()',
        '\tshopWindow.Visible = not shopWindow.Visible',
        'end)',
      ].join('\n'),
    )
  })

  it('lists handlers and variables in Explorer order', () => {
    const { doc, shop, buy, window } = shopDocument()
    const logic = together(
      chain(['MouseEnter', window], ['Hide', shop]),
      chain(['Activated', buy], ['Show', window]),
    )
    const source = logicScriptSource(withLogic(doc, logic))!
    expect(source.indexOf('local shop =')).toBeLessThan(
      source.indexOf('local buyButton ='),
    )
    expect(source.indexOf('buyButton.Activated')).toBeLessThan(
      source.indexOf('shopWindow.MouseEnter'),
    )
  })

  it('leaves out graph nodes without a usable element', () => {
    const { doc, shop, buy, window } = shopDocument()
    const logic = chain(
      ['Activated', buy],
      ['Show', null], // nothing picked yet
      ['Hide', 'deleted'], // its element is gone
      ['Show', window],
    )
    const source = logicScriptSource(withLogic(doc, logic))!
    expect(source).toContain(
      'buyButton.Activated:Connect(function()\n\tshopWindow.Visible = true\nend)',
    )
    // A press event on a Frame (not a button) makes no handler at all.
    const onFrame = chain(['Activated', shop], ['Show', window])
    expect(logicScriptSource(withLogic(doc, onFrame))).toBeNull()
  })

  it('is null when the graph does nothing', () => {
    const { doc, buy } = shopDocument()
    expect(logicScriptSource(doc)).toBeNull()
    // An event with no action after it.
    expect(
      logicScriptSource(withLogic(doc, chain(['Activated', buy]))),
    ).toBeNull()
  })

  it('notes a path that a shared name makes ambiguous', () => {
    const { doc, store, shop, buy } = shopDocument()
    const twin = store.getState().addNode(shop, 'TextButton')
    store.getState().renameNode(twin, 'BuyButton')
    const logic = chain(['Activated', buy], ['Hide', shop])
    const shared = store.getState().document
    expect(doc).not.toBe(shared)
    expect(logicScriptSource(withLogic(shared, logic))).toContain(
      '-- WaitForChild finds the first one. Give them different names.\nlocal buyButton =',
    )
  })
})

describe('compileLogic', () => {
  it('says which graph nodes each line comes from', () => {
    const { doc, buy, window } = shopDocument()
    const logic = chain(['Activated', buy], ['Show', window], ['Hide', buy])
    const { source, lines } = compileLogic(withLogic(doc, logic))!
    const text = source.split('\n')
    // One entry per line (the source ends with a line break).
    expect(lines).toHaveLength(text.length - 1)
    const linesOf = (id: string) =>
      lines.flatMap((from, i) => (from.includes(id) ? [text[i]] : []))
    expect(linesOf('g1')).toEqual([
      'local buyButton = gui:WaitForChild("Shop"):WaitForChild("BuyButton")',
      '-- When BuyButton is pressed',
      'buyButton.Activated:Connect(function()',
      'end)',
    ])
    expect(linesOf('g2')).toEqual([
      'local shopWindow = gui:WaitForChild("ShopWindow")',
      '\tshopWindow.Visible = true',
    ])
    // Hide uses BuyButton too, so it shares that variable's line.
    expect(linesOf('g3')).toEqual([
      'local buyButton = gui:WaitForChild("Shop"):WaitForChild("BuyButton")',
      '\tbuyButton.Visible = false',
    ])
    // The header belongs to nothing.
    expect(
      lines.slice(0, HEADER.length).every((from) => from.length === 0),
    ).toBe(true)
  })

  it('gives an action reached from two events both of its lines', () => {
    const { doc, buy, shop, window } = shopDocument()
    const logic = chain(['Activated', buy], ['Show', window])
    logic.nodes.g3 = {
      id: 'g3',
      kind: 'MouseEnter',
      at: { x: 0, y: 100 },
      element: shop,
    }
    logic.wires.push({ id: 'w2', from: 'g3', to: 'g2' })
    const { lines } = compileLogic(withLogic(doc, logic))!
    expect(
      lines.filter((from) => from.length === 1 && from[0] === 'g2'),
    ).toHaveLength(3) // its variable, then once in each handler
  })
})

describe('leftOutReason', () => {
  it('is null for a graph node in the script', () => {
    const { doc, buy, window } = shopDocument()
    const withGraph = withLogic(
      doc,
      chain(['Activated', buy], ['Show', window]),
    )
    expect(leftOutReason(withGraph, compileLogic(withGraph), 'g1')).toBeNull()
    expect(leftOutReason(withGraph, compileLogic(withGraph), 'g2')).toBeNull()
  })

  it('explains why a graph node is left out', () => {
    const { doc, buy, shop, window } = shopDocument()
    const graph = chain(['Activated', buy], ['Show', null], ['Hide', 'gone'])
    // An event with nothing after it, and an action nothing leads to.
    graph.nodes.g4 = {
      id: 'g4',
      kind: 'MouseEnter',
      at: { x: 0, y: 100 },
      element: shop,
    }
    graph.nodes.g5 = {
      id: 'g5',
      kind: 'Show',
      at: { x: 0, y: 200 },
      element: window,
    }
    graph.nodes.g6 = {
      id: 'g6',
      kind: 'Activated',
      at: { x: 0, y: 300 },
      element: shop,
    }
    const withGraph = withLogic(doc, graph)
    const compiled = compileLogic(withGraph)
    const why = (id: string) => leftOutReason(withGraph, compiled, id)
    expect(why('g2')).toBe('it has no element yet')
    expect(why('g3')).toBe('its element was deleted')
    expect(why('g4')).toBe(
      'nothing happens after it yet; wire an action after it',
    )
    expect(why('g5')).toBe('no event leads to it yet; wire one to it')
    expect(why('g6')).toBe('it needs a button')
    // g1 has no usable action after it either (they're left out).
    expect(compiled).toBeNull()
  })
})
