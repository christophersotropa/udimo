import { describe, expect, it } from 'vitest'
import {
  canConnect,
  canTarget,
  chainFrom,
  elementChoices,
  elementProblem,
  kindFits,
  type LogicGraph,
  lostReferences,
  pinsOf,
  remotesUsed,
  searchGraphKinds,
  setModeOf,
  settingsProblem,
} from './graph.ts'
import { chain, node, shopDocument, wire, withLogic } from './testGraphs.ts'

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
  // A flow wire from `from`'s "next" to `to`'s "in".
  const flow = (from: string, to: string) => ({
    from,
    fromPin: 'next',
    to,
    toPin: 'in',
  })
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
    expect(canConnect(graph(), flow('g3', 'lone'))).toBe(true)
    expect(canConnect(graph(), flow('g1', 'lone'))).toBe(true) // replaces g1 → g2
  })

  it('refuses a wire into an event, or to itself', () => {
    expect(canConnect(graph(), flow('lone', 'g1'))).toBe(false)
    expect(canConnect(graph(), flow('g2', 'g2'))).toBe(false)
  })

  it('refuses a wire that would make a loop', () => {
    expect(canConnect(graph(), flow('g3', 'g2'))).toBe(false)
  })

  it('refuses graph nodes that aren’t there', () => {
    expect(canConnect(graph(), flow('g1', 'gone'))).toBe(false)
  })
})

describe('searchGraphKinds', () => {
  it('lists everything, events first', () => {
    const kinds = searchGraphKinds('')
    expect(kinds.slice(0, 3)).toEqual(['Activated', 'MouseEnter', 'MouseLeave'])
    expect(kinds).toHaveLength(22)
    // Values last.
    expect(kinds.slice(-3)).toEqual(['Compare', 'GetProperty', 'GetVariable'])
  })

  it('matches titles, hints and Roblox names', () => {
    expect(searchGraphKinds('press')).toEqual([
      'Activated',
      'MouseButton1Down',
      'MouseButton1Up',
      'TextSubmitted', // "Enter is pressed in a text box"
    ])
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
      'PlayAnimation',
      'FireServer',
      'Branch',
      'SetVariable',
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

describe('branches, values and variables', () => {
  // coins (a number) and isOpen (a true/false), and one of each new node.
  const graph = (): LogicGraph => ({
    nodes: {
      press: node('press', 'Activated'),
      branch: node('branch', 'Branch'),
      compare: node('compare', 'Compare'),
      coins: node('coins', 'GetVariable', { variable: 'v1' }),
      open: node('open', 'GetVariable', { variable: 'v2' }),
      setCoins: node('setCoins', 'SetVariable', { variable: 'v1' }),
      toggle: node('toggle', 'SetVariable', { variable: 'v2', mode: 'toggle' }),
    },
    wires: [],
    variables: {
      v1: { id: 'v1', name: 'coins', type: 'number', initial: 0 },
      v2: { id: 'v2', name: 'isOpen', type: 'boolean', initial: false },
    },
  })

  it('gives each kind its pins', () => {
    const g = graph()
    expect(pinsOf(g, g.nodes.branch)).toEqual({
      flowIn: true,
      flowOut: ['true', 'false'],
      inputs: [{ pin: 'condition', type: 'boolean' }],
      output: null,
    })
    expect(pinsOf(g, g.nodes.compare).output).toBe('boolean')
    expect(pinsOf(g, g.nodes.coins).output).toBe('number')
    expect(pinsOf(g, g.nodes.open).output).toBe('boolean')
    // Set takes a value of its variable's type; Toggle takes none.
    expect(pinsOf(g, g.nodes.setCoins).inputs).toEqual([
      { pin: 'value', type: 'number' },
    ])
    expect(pinsOf(g, g.nodes.toggle).inputs).toEqual([])
  })

  it('only wires a value into an input of the same type', () => {
    const g = graph()
    const value = (from: string, to: string, toPin: string) =>
      canConnect(g, { from, fromPin: 'value', to, toPin })
    expect(value('compare', 'branch', 'condition')).toBe(true)
    expect(value('open', 'branch', 'condition')).toBe(true)
    expect(value('coins', 'branch', 'condition')).toBe(false) // a number
    expect(value('coins', 'compare', 'a')).toBe(true)
    expect(value('coins', 'setCoins', 'value')).toBe(true)
    // Not into a flow pin, and not from a flow pin into a value input.
    expect(value('coins', 'setCoins', 'in')).toBe(false)
    expect(
      canConnect(g, {
        from: 'press',
        fromPin: 'next',
        to: 'compare',
        toPin: 'a',
      }),
    ).toBe(false)
  })

  it('wires a Branch’s ways out like any other', () => {
    const g = graph()
    const out = (pin: string, to: string) =>
      canConnect(g, { from: 'branch', fromPin: pin, to, toPin: 'in' })
    expect(out('true', 'setCoins')).toBe(true)
    expect(out('false', 'toggle')).toBe(true)
    expect(out('next', 'toggle')).toBe(false) // a Branch has no "next"
    // Value nodes have no flow pins.
    expect(out('true', 'compare')).toBe(false)
  })

  it('refuses a flow loop through a Branch', () => {
    const g = graph()
    g.wires.push(wire('setCoins', 'branch'), wire('branch', 'toggle', 'true'))
    expect(
      canConnect(g, {
        from: 'toggle',
        fromPin: 'next',
        to: 'setCoins',
        toPin: 'in',
      }),
    ).toBe(false)
  })

  it('falls back to Set when a mode doesn’t fit the variable', () => {
    const g = graph()
    g.nodes.setCoins.settings = { variable: 'v1', mode: 'toggle' }
    expect(setModeOf(g, g.nodes.setCoins)).toBe('set')
    g.nodes.toggle.settings = { variable: 'v2', mode: 'change' }
    expect(setModeOf(g, g.nodes.toggle)).toBe('set')
  })

  it('says what a Branch or variable node still needs', () => {
    const doc = withLogic(shopDocument().doc, graph())
    const logic = doc.logic!
    expect(settingsProblem(doc, logic.nodes.branch)).toBe(
      'nothing is wired into its condition yet',
    )
    logic.nodes.coins.settings = { variable: null }
    expect(settingsProblem(doc, logic.nodes.coins)).toBe(
      'it has no variable picked yet',
    )
    logic.nodes.open.settings = { variable: 'gone' }
    expect(settingsProblem(doc, logic.nodes.open)).toBe(
      'its variable was deleted',
    )
    // Something unfinished wired in makes the node unfinished too.
    logic.wires.push(wire('open', 'branch', 'value', 'condition'))
    expect(settingsProblem(doc, logic.nodes.branch)).toBe(
      'the “Get variable” wired into it isn’t finished',
    )
  })
})

describe('the new events and Get property', () => {
  it('fit the elements they need', () => {
    const { doc, store, buy, shop } = shopDocument()
    const box = store.getState().addNode(doc.rootId, 'TextBox')
    const withBox = store.getState().document
    expect(kindFits(withBox, 'TextSubmitted', box)).toBe(true)
    expect(kindFits(withBox, 'TextSubmitted', buy)).toBe(false) // a TextButton
    expect(kindFits(withBox, 'MouseButton1Down', buy)).toBe(true)
    expect(kindFits(withBox, 'MouseButton1Up', shop)).toBe(false)
    // When the UI starts needs no element, so it has no element problem.
    expect(elementProblem(withBox, node('s', 'Start'))).toBeNull()
  })

  it('give Get property the type of its property', () => {
    const graph: LogicGraph = {
      nodes: {
        visible: node('visible', 'GetProperty', { property: 'Visible' }),
        fade: node('fade', 'GetProperty', {
          property: 'BackgroundTransparency',
        }),
        none: node('none', 'GetProperty'),
      },
      wires: [],
    }
    expect(pinsOf(graph, graph.nodes.visible).output).toBe('boolean')
    expect(pinsOf(graph, graph.nodes.fade).output).toBe('number')
    expect(pinsOf(graph, graph.nodes.none).output).toBeNull()
  })

  it('won’t read a property a wire can’t carry', () => {
    const { doc, shop } = shopDocument()
    const position = node('p', 'GetProperty', { property: 'Position' }, shop)
    expect(settingsProblem(doc, position)).toBe(
      'Position can’t go down a value wire (only numbers and true/false)',
    )
  })
})

describe('RemoteEvents', () => {
  it('need a name, and list the ones the graph uses', () => {
    const { doc } = shopDocument()
    const graph: LogicGraph = {
      nodes: {
        a: node('a', 'FireServer', { remote: ' BuyItem ' }),
        b: node('b', 'OnClientEvent', { remote: 'ShowReward' }),
        c: node('c', 'FireServer', { remote: 'BuyItem' }),
        d: node('d', 'FireServer'),
      },
      wires: [],
    }
    expect(remotesUsed(graph)).toEqual(['BuyItem', 'ShowReward'])
    expect(settingsProblem(withLogic(doc, graph), graph.nodes.d)).toBe(
      'it has no RemoteEvent name yet',
    )
  })
})
