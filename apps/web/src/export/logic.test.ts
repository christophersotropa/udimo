import { describe, expect, it } from 'vitest'
import type { LogicGraph } from '../model/graph.ts'
import {
  chain,
  node,
  shopDocument,
  slideInDocument,
  together,
  wire,
  withLogic,
} from '../model/testGraphs.ts'
import {
  compileLogic,
  HEADER as SCRIPT_HEADER,
  leftOutReason,
  logicScriptSource,
} from './logic.ts'

const HEADER = [...SCRIPT_HEADER, '', 'local gui = script.Parent', '']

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
    expect(why('g6')).toBe('it needs a button (TextButton or ImageButton)')
    // g1 has no usable action after it either (they're left out).
    expect(compiled).toBeNull()
  })
})

describe('the text, property, tween and wait actions', () => {
  it('sets text, properties, and waits', () => {
    const { doc, buy, window } = shopDocument()
    const logic = chain(
      ['Activated', buy],
      ['SetText', buy],
      ['Wait', null],
      ['SetProperty', window],
    )
    logic.nodes.g2.settings = { text: 'Bought "it"!' }
    logic.nodes.g3.settings = { seconds: 0.5 }
    logic.nodes.g4.settings = {
      property: 'BackgroundColor3',
      value: { r: 1, g: 0, b: 0 },
    }
    const source = logicScriptSource(withLogic(doc, logic))!
    expect(source).toContain(
      [
        'buyButton.Activated:Connect(function()',
        '\tbuyButton.Text = "Bought \\"it\\"!"',
        '\ttask.wait(0.5)',
        '\tshopWindow.BackgroundColor3 = Color3.fromRGB(255, 0, 0)',
        'end)',
      ].join('\n'),
    )
    expect(source).not.toContain('TweenService')
  })

  it('tweens with TweenService, fetched once at the top', () => {
    const { doc, buy, window } = shopDocument()
    const logic = chain(
      ['Activated', buy],
      ['Tween', window],
      ['Tween', window],
    )
    logic.nodes.g2.settings = {
      property: 'Position',
      value: { xs: 0.5, xo: 10.4, ys: 0, yo: 0 },
    }
    logic.nodes.g3.settings = {
      property: 'BackgroundTransparency',
      value: 1,
      seconds: 2,
      easingStyle: 'Linear',
      easingDirection: 'In',
      waitToFinish: true,
    }
    const source = logicScriptSource(withLogic(doc, logic))!
    expect(source).toContain(
      [
        '',
        'local TweenService = game:GetService("TweenService")',
        'local gui = script.Parent',
      ].join('\n'),
    )
    expect(source).toContain(
      [
        '\tTweenService:Create(shopWindow, TweenInfo.new(0.3, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {',
        '\t\tPosition = UDim2.new(0.5, 10, 0, 0),',
        '\t}):Play()',
        '\tlocal tween = TweenService:Create(shopWindow, TweenInfo.new(2, Enum.EasingStyle.Linear, Enum.EasingDirection.In), {',
        '\t\tBackgroundTransparency = 1,',
        '\t})',
        '\ttween:Play()',
        '\ttween.Completed:Wait() -- until it finishes',
      ].join('\n'),
    )
  })

  it('leaves out a property action with no property, and says why', () => {
    const { doc, buy, window } = shopDocument()
    const graph = chain(
      ['Activated', buy],
      ['SetProperty', window],
      ['Show', window],
    )
    const withGraph = withLogic(doc, graph)
    const compiled = compileLogic(withGraph)!
    expect(compiled.source).not.toContain('shopWindow.undefined')
    expect(leftOutReason(withGraph, compiled, 'g2')).toBe(
      'it has no property picked yet',
    )
    expect(compiled.source).toContain('\tshopWindow.Visible = true')
  })

  it('keeps the script’s own names free of element variables', () => {
    const { store, doc, buy } = shopDocument()
    const { addNode, renameNode } = store.getState()
    const task = addNode(doc.rootId, 'Frame')
    renameNode(task, 'task')
    const logic = chain(['Activated', buy], ['Hide', task])
    const source = logicScriptSource(
      withLogic(store.getState().document, logic),
    )!
    expect(source).toContain('local task2 = gui:WaitForChild("task")')
  })
})

describe('branches, comparisons and variables', () => {
  // "BuyButton is pressed" → change coins by 1 → if coins >= 3 then show
  // the window, else set the button's text.
  function counter() {
    const { doc, buy, window } = shopDocument()
    const logic: LogicGraph = {
      nodes: {
        press: node('press', 'Activated', undefined, buy),
        add: node('add', 'SetVariable', {
          variable: 'v1',
          mode: 'change',
          value: 1,
        }),
        branch: node('branch', 'Branch'),
        compare: node('compare', 'Compare', { operator: '>=', b: 3 }),
        coins: node('coins', 'GetVariable', { variable: 'v1' }),
        show: node('show', 'Show', undefined, window),
        text: node('text', 'SetText', { text: 'Keep going' }, buy),
      },
      wires: [
        wire('press', 'add'),
        wire('add', 'branch'),
        wire('coins', 'compare', 'value', 'a'),
        wire('compare', 'branch', 'value', 'condition'),
        wire('branch', 'show', 'true'),
        wire('branch', 'text', 'false'),
      ],
      variables: {
        v1: { id: 'v1', name: 'coins', type: 'number', initial: 0 },
      },
    }
    return withLogic(doc, logic)
  }

  it('writes variables, changes and if/else', () => {
    expect(logicScriptSource(counter())).toBe(
      [
        ...HEADER,
        'local buyButton = gui:WaitForChild("Shop"):WaitForChild("BuyButton")',
        'local shopWindow = gui:WaitForChild("ShopWindow")',
        '',
        'local coins = 0',
        '',
        '-- When BuyButton is pressed',
        'buyButton.Activated:Connect(function()',
        '\tcoins += 1',
        '\tif coins >= 3 then',
        '\t\tshopWindow.Visible = true',
        '\telse',
        '\t\tbuyButton.Text = "Keep going"',
        '\tend',
        'end)',
        '',
      ].join('\n'),
    )
  })

  it('turns the condition round when only False does something', () => {
    const doc = counter()
    doc.logic!.wires = doc.logic!.wires.filter((w) => w.to !== 'show')
    expect(logicScriptSource(doc)).toContain(
      '\tif not (coins >= 3) then\n\t\tbuyButton.Text = "Keep going"\n\tend',
    )
  })

  it('lights up the if line for the Compare and Get variable feeding it', () => {
    const { source, lines } = compileLogic(counter())!
    const text = source.split('\n')
    const linesOf = (id: string) =>
      lines.flatMap((from, i) => (from.includes(id) ? [text[i]] : []))
    expect(linesOf('compare')).toEqual(['\tif coins >= 3 then'])
    expect(linesOf('coins')).toEqual([
      'local coins = 0',
      '\tif coins >= 3 then',
    ])
    expect(linesOf('branch')).toEqual([
      '\tif coins >= 3 then',
      '\telse',
      '\tend',
    ])
  })

  it('sets and toggles, with a value wired in or typed', () => {
    const { doc, buy } = shopDocument()
    const logic: LogicGraph = {
      nodes: {
        press: node('press', 'Activated', undefined, buy),
        set: node('set', 'SetVariable', { variable: 'v2' }),
        toggle: node('toggle', 'SetVariable', {
          variable: 'v2',
          mode: 'toggle',
        }),
        big: node('big', 'SetVariable', { variable: 'v1', value: 5.5 }),
        compare: node('compare', 'Compare', { operator: '~=', a: 1, b: 2 }),
      },
      wires: [
        wire('press', 'set'),
        wire('set', 'toggle'),
        wire('toggle', 'big'),
        wire('compare', 'set', 'value', 'value'),
      ],
      variables: {
        v1: { id: 'v1', name: 'Coins total', type: 'number', initial: 10 },
        v2: { id: 'v2', name: 'open', type: 'boolean', initial: true },
      },
    }
    const source = logicScriptSource(withLogic(doc, logic))!
    expect(source).toContain('local coinsTotal = 10\nlocal open = true')
    expect(source).toContain(
      '\topen = 1 ~= 2\n\topen = not open\n\tcoinsTotal = 5.5',
    )
  })

  it('stops at a Branch with no condition, and explains a lone value', () => {
    const doc = counter()
    doc.logic!.wires = doc.logic!.wires.filter((w) => w.from !== 'compare')
    const compiled = compileLogic(doc)!
    expect(compiled.source).toContain('\tcoins += 1\nend)')
    expect(leftOutReason(doc, compiled, 'branch')).toBe(
      'nothing is wired into its condition yet',
    )
    expect(leftOutReason(doc, compiled, 'compare')).toBe(
      'its value isn’t wired into anything that runs yet',
    )
  })
})

describe('more events and Get property', () => {
  it('writes press down, release and submit handlers', () => {
    const { doc, store, buy, window } = shopDocument()
    const box = store.getState().addNode(doc.rootId, 'TextBox')
    store.getState().renameNode(box, 'NameBox')
    const logic: LogicGraph = {
      nodes: {
        down: node('down', 'MouseButton1Down', undefined, buy),
        up: node('up', 'MouseButton1Up', undefined, buy),
        submit: node('submit', 'TextSubmitted', undefined, box),
        show: node('show', 'Show', undefined, window),
        hide: node('hide', 'Hide', undefined, window),
        hide2: node('hide2', 'Hide', undefined, window),
      },
      wires: [
        wire('down', 'show'),
        wire('up', 'hide'),
        wire('submit', 'hide2'),
      ],
    }
    const source = logicScriptSource(
      withLogic(store.getState().document, logic),
    )!
    expect(source).toContain(
      '-- When BuyButton is pressed down\nbuyButton.MouseButton1Down:Connect(function()',
    )
    expect(source).toContain(
      '-- When BuyButton is released\nbuyButton.MouseButton1Up:Connect(function()',
    )
    expect(source).toContain(
      [
        '-- When Enter is pressed in NameBox',
        'nameBox.FocusLost:Connect(function(enterPressed)',
        '\tif not enterPressed then return end',
        '\tshopWindow.Visible = false',
        'end)',
      ].join('\n'),
    )
  })

  it('runs When the UI starts once, at the end of the script', () => {
    const { doc, buy, window } = shopDocument()
    const logic: LogicGraph = {
      nodes: {
        start: node('start', 'Start'),
        hide: node('hide', 'Hide', undefined, window),
        press: node('press', 'Activated', undefined, buy),
        show: node('show', 'Show', undefined, window),
      },
      wires: [wire('start', 'hide'), wire('press', 'show')],
    }
    const source = logicScriptSource(withLogic(doc, logic))!
    expect(
      source.endsWith(
        'end)\n\n-- When the UI starts\nshopWindow.Visible = false\n',
      ),
    ).toBe(true)
  })

  it('compiles even when only When the UI starts does anything', () => {
    const { doc, window } = shopDocument()
    const logic: LogicGraph = {
      nodes: {
        start: node('start', 'Start'),
        hide: node('hide', 'Hide', undefined, window),
      },
      wires: [wire('start', 'hide')],
    }
    expect(logicScriptSource(withLogic(doc, logic))).toContain(
      'local shopWindow = gui:WaitForChild("ShopWindow")\n\n-- When the UI starts\nshopWindow.Visible = false',
    )
  })

  it('reads a property into a Branch', () => {
    const { doc, buy, window } = shopDocument()
    const logic: LogicGraph = {
      nodes: {
        press: node('press', 'Activated', undefined, buy),
        branch: node('branch', 'Branch'),
        isOpen: node('isOpen', 'GetProperty', { property: 'Visible' }, window),
        hide: node('hide', 'Hide', undefined, window),
        show: node('show', 'Show', undefined, window),
      },
      wires: [
        wire('press', 'branch'),
        wire('isOpen', 'branch', 'value', 'condition'),
        wire('branch', 'hide', 'true'),
        wire('branch', 'show', 'false'),
      ],
    }
    expect(logicScriptSource(withLogic(doc, logic))).toContain(
      '\tif shopWindow.Visible then\n\t\tshopWindow.Visible = false\n\telse\n\t\tshopWindow.Visible = true\n\tend',
    )
  })
})

describe('hover and press looks', () => {
  it('writes the helper once and a call per element, even with no graph', () => {
    const { doc, store, buy, shop } = shopDocument()
    const red = { r: 1, g: 0, b: 0 }
    store.getState().setStates(buy, {
      hover: { BackgroundColor3: red },
      pressed: { BackgroundTransparency: 0.5 },
      seconds: 0.2,
    })
    store.getState().setStates(shop, { hover: { Rotation: 5 } })
    expect(doc.logic).toBeUndefined()
    const source = logicScriptSource(store.getState().document)!
    expect(source).toContain(
      'local TweenService = game:GetService("TweenService")\nlocal gui = script.Parent',
    )
    expect(source.match(/local function addLooks/g)).toHaveLength(1)
    // Explorer order: Shop, then BuyButton inside it.
    expect(source).toContain(
      [
        'addLooks(shop, {',
        '\tnormal = { Rotation = 0 },',
        '\thover = { Rotation = 5 },',
        '}, 0.15)',
        '',
        'addLooks(buyButton, {',
        '\tnormal = { BackgroundColor3 = Color3.fromRGB(255, 255, 255), BackgroundTransparency = 0 },',
        '\thover = { BackgroundColor3 = Color3.fromRGB(255, 0, 0), BackgroundTransparency = 0 },',
        '\tpressed = { BackgroundColor3 = Color3.fromRGB(255, 0, 0), BackgroundTransparency = 0.5 },',
        '}, 0.2)',
      ].join('\n'),
    )
  })

  it('writes looks before the graph’s handlers', () => {
    const { store, buy, window } = shopDocument()
    store.getState().setStates(buy, { hover: { Rotation: 5 } })
    const logic = chain(['Activated', buy], ['Show', window])
    const source = logicScriptSource(
      withLogic(store.getState().document, logic),
    )!
    expect(source.indexOf('addLooks(buyButton')).toBeLessThan(
      source.indexOf('buyButton.Activated:Connect'),
    )
  })
})

describe('RemoteEvents', () => {
  // Pressing Buy tells the server "BuyItem"; when the server says
  // "ShowReward", the window shows.
  function talking() {
    const { doc, buy, window } = shopDocument()
    const logic: LogicGraph = {
      nodes: {
        press: node('press', 'Activated', undefined, buy),
        tell: node('tell', 'FireServer', { remote: 'BuyItem' }),
        heard: node('heard', 'OnClientEvent', { remote: 'ShowReward' }),
        show: node('show', 'Show', undefined, window),
      },
      wires: [wire('press', 'tell'), wire('heard', 'show')],
    }
    return withLogic(doc, logic)
  }

  it('finds them in ReplicatedStorage, fires one and listens to the other', () => {
    const source = logicScriptSource(talking())!
    expect(source).toContain(
      'local ReplicatedStorage = game:GetService("ReplicatedStorage")\nlocal gui = script.Parent',
    )
    expect(source).toContain(
      [
        '-- RemoteEvents in ReplicatedStorage, shared with the server',
        'local buyItem = ReplicatedStorage:WaitForChild("BuyItem")',
        'local showReward = ReplicatedStorage:WaitForChild("ShowReward")',
      ].join('\n'),
    )
    expect(source).toContain(
      'buyButton.Activated:Connect(function()\n\tbuyItem:FireServer()\nend)',
    )
    // The server's events come after the elements'.
    expect(source).toContain(
      [
        '-- When the server fires "ShowReward"',
        'showReward.OnClientEvent:Connect(function()',
        '\tshopWindow.Visible = true',
        'end)',
      ].join('\n'),
    )
    expect(source.indexOf('buyButton.Activated')).toBeLessThan(
      source.indexOf('showReward.OnClientEvent'),
    )
  })

  it('lists the RemoteEvents it uses', () => {
    expect(compileLogic(talking())!.remotes).toEqual(['BuyItem', 'ShowReward'])
  })

  it('leaves out a node with no RemoteEvent name', () => {
    const doc = talking()
    doc.logic!.nodes.tell.settings = { remote: '  ' }
    const compiled = compileLogic(doc)!
    expect(compiled.source).not.toContain('FireServer')
    expect(compiled.remotes).toEqual(['ShowReward'])
  })
})

describe('animations', () => {
  // Pressing Buy plays SlideIn.
  function playing() {
    const { doc, buy } = slideInDocument()
    const logic: LogicGraph = {
      nodes: {
        press: node('press', 'Activated', undefined, buy),
        play: node('play', 'PlayAnimation', { animation: 'a1' }),
      },
      wires: [wire('press', 'play')],
    }
    return withLogic(doc, logic)
  }

  it('writes the helper and the animation’s keyframes, in time order', () => {
    const source = logicScriptSource(playing())!
    expect(source).toContain(
      'local TweenService = game:GetService("TweenService")',
    )
    expect(source.match(/local function playAnimation/g)).toHaveLength(1)
    expect(source).toContain(
      [
        '-- "SlideIn"',
        'local slideInAnimation = {',
        '\tloop = false,',
        '\tlength = 0.5,',
        '\trun = 0,',
        '\ttracks = {',
        '\t\t{',
        '\t\t\telement = shopWindow,',
        '\t\t\tproperty = "Position",',
        '\t\t\tkeys = {',
        '\t\t\t\t{ time = 0.3, value = UDim2.new(0.5, 0, 0.5, 0), style = Enum.EasingStyle.Quad, direction = Enum.EasingDirection.Out },',
        '\t\t\t\t{ time = 0.5, value = UDim2.new(0.5, 0, 0.45, 0), style = Enum.EasingStyle.Back, direction = Enum.EasingDirection.Out },',
        '\t\t\t},',
        '\t\t},',
        '\t},',
        '}',
      ].join('\n'),
    )
    expect(source).toContain(
      'buyButton.Activated:Connect(function()\n\tplayAnimation(slideInAnimation)\nend)',
    )
  })

  it('loops only when it has a length', () => {
    const doc = playing()
    doc.animations!.a1 = { ...doc.animations!.a1, loop: true }
    expect(logicScriptSource(doc)).toContain('\tloop = true,')
    doc.animations!.a1.tracks[0].keyframes =
      doc.animations!.a1.tracks[0].keyframes.map((k) => ({ ...k, time: 0 }))
    expect(logicScriptSource(doc)).toContain('\tloop = false,')
  })

  it('leaves out a Play animation with nothing to play, and says why', () => {
    const doc = playing()
    doc.animations!.a1 = { ...doc.animations!.a1, tracks: [] }
    const compiled = compileLogic(doc)
    expect(compiled).toBeNull()
    expect(leftOutReason(doc, compiled, 'play')).toBe(
      '“SlideIn” has nothing to play yet',
    )
  })
})

describe('comment boxes', () => {
  it('put their title above the handlers whose event is inside them', () => {
    const { doc: shop, buy, window } = shopDocument()
    const logic: LogicGraph = {
      nodes: {
        press: {
          ...node('press', 'Activated', undefined, buy),
          at: { x: 100, y: 100 },
        },
        show: {
          ...node('show', 'Show', undefined, window),
          at: { x: 400, y: 100 },
        },
      },
      wires: [wire('press', 'show')],
      comments: {
        k: {
          id: 'k',
          title: 'Shop\nopen',
          color: 'blue',
          at: { x: 50, y: 50 },
          size: { width: 600, height: 200 },
        },
      },
    }
    expect(logicScriptSource(withLogic(shop, logic))).toContain(
      '-- Shop open\n-- When BuyButton is pressed\nbuyButton.Activated:Connect',
    )
  })
})
