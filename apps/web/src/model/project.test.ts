import { describe, expect, it } from 'vitest'
import { createSampleDocument } from '../app/sampleDocument.ts'
import { createDocumentStore } from '../store/documentStore.ts'
import {
  PROJECT_VERSION,
  ProjectFileError,
  parseProject,
  serializeProject,
} from './project.ts'
import {
  chain,
  shopDocument,
  slideInDocument,
  withLogic,
} from './testGraphs.ts'
import { PICTURE } from './testPictures.ts'
import type { UiDocument } from './types.ts'

// The parsed shape of a project file, loosely typed so tests can break it.
type FileData = {
  format: string
  version: number
  document: {
    rootId: string
    nodes: Record<string, Record<string, unknown>>
  }
}

// ScreenGui > frame > label, as a project file.
function setup() {
  const store = createDocumentStore()
  const { addNode } = store.getState()
  const rootId = store.getState().document.rootId
  const frame = addNode(rootId, 'Frame')
  const label = addNode(frame, 'TextLabel')
  return { doc: store.getState().document, rootId, frame, label }
}

// A valid project file, changed by `edit` to test one problem at a time.
function brokenFile(
  edit: (data: FileData, ids: ReturnType<typeof setup>) => void,
) {
  const ids = setup()
  const data = JSON.parse(serializeProject(ids.doc)) as FileData
  edit(data, ids)
  return JSON.stringify(data)
}

function expectRejected(text: string, message: string) {
  expect(() => parseProject(text)).toThrow(ProjectFileError)
  expect(() => parseProject(text)).toThrow(message)
}

describe('serializeProject and parseProject', () => {
  it('give back the same document', () => {
    const doc = createSampleDocument()
    expect(parseProject(serializeProject(doc))).toEqual(doc)
  })

  it('keep the locked flag', () => {
    const store = createDocumentStore()
    const { addNode, setLocked } = store.getState()
    const id = addNode(store.getState().document.rootId, 'Frame')
    setLocked(id, true)

    const doc = parseProject(serializeProject(store.getState().document))
    expect(doc.nodes[id].locked).toBe(true)
  })

  it('keep modifiers', () => {
    const store = createDocumentStore()
    const { addNode, addModifier, updateModifier } = store.getState()
    const id = addNode(store.getState().document.rootId, 'Frame')
    addModifier(id, 'UICorner')
    addModifier(id, 'UIStroke')
    updateModifier(id, 'UIStroke', { Color: { r: 1, g: 0, b: 0 } })

    const doc = store.getState().document
    expect(parseProject(serializeProject(doc))).toEqual(doc)
  })

  it('keep italic, and open fonts saved before italic existed', () => {
    const store = createDocumentStore()
    const { addNode } = store.getState()
    const root = store.getState().document.rootId
    addNode(root, 'TextLabel', {
      FontFace: { family: 'Roboto', weight: 'Bold', style: 'Italic' },
    })
    addNode(root, 'TextLabel', {
      FontFace: { family: 'Roboto', weight: 'Bold' }, // no style
    })
    const doc = store.getState().document
    expect(parseProject(serializeProject(doc))).toEqual(doc)
  })

  it('label the file with its format and version', () => {
    const data = JSON.parse(serializeProject(setup().doc)) as FileData
    expect(data.format).toBe('udimo')
    expect(data.version).toBe(PROJECT_VERSION)
  })
})

describe('parseProject rejects', () => {
  it('text that is not JSON', () => {
    expectRejected('{ not json', 'not valid JSON')
  })

  it('JSON that is not a project', () => {
    expectRejected('{"name": "something else"}', 'not an Udimo project')
    expectRejected('[1, 2, 3]', 'not an Udimo project')
  })

  it('a file from a newer Udimo', () => {
    const text = brokenFile((data) => {
      data.version = PROJECT_VERSION + 1
    })
    expectRejected(text, 'newer version')
  })

  it('a root that is not a ScreenGui', () => {
    const text = brokenFile((data, { frame }) => {
      data.document.rootId = frame
    })
    expectRejected(text, 'ScreenGui')
  })

  it('a child that does not exist', () => {
    const text = brokenFile((data, { rootId }) => {
      data.document.nodes[rootId].children = ['missing']
    })
    expectRejected(text, 'tree is broken')
  })

  it('an element listed in two places', () => {
    const text = brokenFile((data, { rootId, label }) => {
      ;(data.document.nodes[rootId].children as string[]).push(label)
    })
    expectRejected(text, 'tree is broken')
  })

  it('an element outside the tree', () => {
    const text = brokenFile((data, { rootId }) => {
      data.document.nodes[rootId].children = []
    })
    expectRejected(text, 'outside the tree')
  })

  it('an unknown class', () => {
    const text = brokenFile((data, { frame }) => {
      data.document.nodes[frame].className = 'Part'
    })
    expectRejected(text, 'unknown class')
  })

  it('a property with the wrong kind of value', () => {
    const badColor = brokenFile((data, { frame }) => {
      data.document.nodes[frame].props = {
        BackgroundColor3: { r: 2, g: 0, b: 0 },
      }
    })
    expectRejected(badColor, 'invalid BackgroundColor3')

    const badSize = brokenFile((data, { frame }) => {
      data.document.nodes[frame].props = {
        Size: { xs: 0, xo: 'ten', ys: 0, yo: 0 },
      }
    })
    expectRejected(badSize, 'invalid Size')
  })

  it('a font weight Roblox does not have', () => {
    const text = brokenFile((data, { label }) => {
      data.document.nodes[label].props = {
        FontFace: { family: 'Roboto', weight: 'Chunky' },
      }
    })
    expectRejected(text, 'invalid FontFace')
  })

  it('a LineHeight Roblox doesn’t allow (1 to 3)', () => {
    const text = brokenFile((data, { label }) => {
      data.document.nodes[label].props = { LineHeight: 5 }
    })
    expectRejected(text, 'invalid')
  })

  it('a text alignment Roblox does not have', () => {
    const text = brokenFile((data, { label }) => {
      data.document.nodes[label].props = { TextXAlignment: 'Middle' }
    })
    expectRejected(text, 'invalid')
  })

  it('a font style Roblox does not have', () => {
    const text = brokenFile((data, { label }) => {
      data.document.nodes[label].props = {
        FontFace: { family: 'Roboto', weight: 'Regular', style: 'Oblique' },
      }
    })
    expectRejected(text, 'invalid FontFace')
  })

  it('a font Udimo does not know', () => {
    const text = brokenFile((data, { label }) => {
      data.document.nodes[label].props = {
        FontFace: { family: 'ComicSans', weight: 'Regular' },
      }
    })
    expectRejected(text, 'invalid FontFace')
  })

  it('a modifier with the wrong kind of value', () => {
    const text = brokenFile((data, { frame }) => {
      data.document.nodes[frame].modifiers = {
        UIStroke: { Thickness: 'thick' },
      }
    })
    expectRejected(text, 'invalid UIStroke Thickness')
  })

  it('a gradient whose keypoint times are out of order', () => {
    const text = brokenFile((data, { frame }) => {
      data.document.nodes[frame].modifiers = {
        UIGradient: {
          Transparency: [
            { time: 0, value: 0 },
            { time: 0.8, value: 1 },
            { time: 0.2, value: 0 },
            { time: 1, value: 0 },
          ],
        },
      }
    })
    expectRejected(text, 'invalid UIGradient Transparency')
  })

  it('a layout option Roblox does not have', () => {
    const text = brokenFile((data, { frame }) => {
      data.document.nodes[frame].modifiers = {
        UIListLayout: { FillDirection: 'Diagonal' },
      }
    })
    expectRejected(text, 'invalid UIListLayout FillDirection')
  })

  it('modifiers on the ScreenGui', () => {
    const text = brokenFile((data, { rootId }) => {
      data.document.nodes[rootId].modifiers = { UICorner: {} }
    })
    expectRejected(text, 'can’t have modifiers')
  })

  it('an id that could break the nodes object', () => {
    // "__proto__" written as a JSON key is a normal key after JSON.parse,
    // which is exactly how it would sneak in.
    const text = brokenFile((data) => {
      data.document.nodes.EVIL = { id: '__proto__' }
    }).replace('"EVIL"', '"__proto__"')
    expectRejected(text, 'invalid element id')
  })
})

describe('parseProject skips', () => {
  it('modifiers it does not know', () => {
    const text = brokenFile((data, { frame }) => {
      data.document.nodes[frame].modifiers = { UIFlex: {}, UICorner: {} }
    })
    const frame = Object.values(parseProject(text).nodes).find(
      (n) => n.className === 'Frame',
    )!
    expect(frame.modifiers).toEqual({ UICorner: {} })
  })

  it('properties and fields it does not know', () => {
    const text = brokenFile((data, { frame }) => {
      data.document.nodes[frame].props = { Draggable: true, Visible: false }
      data.document.nodes[frame].comment = 'from the future'
    })
    const doc = parseProject(text)
    const frame = Object.values(doc.nodes).find((n) => n.className === 'Frame')!
    expect(frame.props).toEqual({ Visible: false })
    expect('comment' in frame).toBe(false)
  })
})

describe('preview pictures in project files', () => {
  function withPicture() {
    const store = createDocumentStore()
    const root = store.getState().document.rootId
    const id = store.getState().addNode(root, 'ImageLabel')
    store.getState().setPreviewImage(id, { key: 'pet', image: PICTURE })
    return { doc: store.getState().document, id }
  }

  it('are kept when saving and opening', () => {
    const { doc } = withPicture()
    expect(parseProject(serializeProject(doc))).toEqual(doc)
  })

  it('refuse a picture that is a link, not written out in the file', () => {
    const { doc } = withPicture()
    const data = JSON.parse(serializeProject(doc))
    data.document.images.pet.dataUrl = 'https://example.com/track.png'
    expectRejected(JSON.stringify(data), 'image that can’t be read')
  })

  it('drop a preview whose picture is missing', () => {
    const { doc, id } = withPicture()
    const data = JSON.parse(serializeProject(doc))
    delete data.document.images
    const opened = parseProject(JSON.stringify(data))
    expect(opened.nodes[id].previewImage).toBeUndefined()
  })

  it('refuse a preview key with odd characters', () => {
    const { doc, id } = withPicture()
    const data = JSON.parse(serializeProject(doc))
    data.document.nodes[id].previewImage = '../../etc'
    expectRejected(JSON.stringify(data), 'invalid preview image')
  })
})

describe('logic graphs in project files', () => {
  // The shop with "pressed → show the window → hide the button".
  function withGraph() {
    const { doc, buy, window } = shopDocument()
    const logic = chain(['Activated', buy], ['Show', window], ['Hide', buy])
    return { doc: withLogic(doc, logic), buy }
  }
  // The saved file as data, to break one thing at a time.
  const fileOf = (doc: UiDocument) => JSON.parse(serializeProject(doc))

  it('are kept when saving and opening', () => {
    const { doc } = withGraph()
    expect(parseProject(serializeProject(doc))).toEqual(doc)
  })

  it('skip graph nodes of a kind this version doesn’t know, with their wires', () => {
    const { doc } = withGraph()
    const data = fileOf(doc)
    data.document.logic.nodes.g2.kind = 'PlaySound' // from a newer Udimo
    const { logic } = parseProject(JSON.stringify(data))
    expect(Object.keys(logic!.nodes)).toEqual(['g1', 'g3'])
    expect(logic!.wires).toEqual([])
  })

  it('keep a graph node whose element is gone, without the element', () => {
    const { doc } = withGraph()
    const data = fileOf(doc)
    data.document.logic.nodes.g3.element = 'deleted'
    const { logic } = parseProject(JSON.stringify(data))
    expect(logic!.nodes.g3.element).toBeNull()
  })

  it('refuse a broken graph node', () => {
    const { doc } = withGraph()
    const data = fileOf(doc)
    data.document.logic.nodes.g2.at = 'top left'
    expectRejected(JSON.stringify(data), 'broken node')
  })

  it('refuse wires that lead to an event, or a second wire out', () => {
    const { doc } = withGraph()
    const intoEvent = fileOf(doc)
    intoEvent.document.logic.wires.push({ id: 'back', from: 'g3', to: 'g1' })
    expectRejected(JSON.stringify(intoEvent), 'broken wire')

    const twoOut = fileOf(doc)
    twoOut.document.logic.wires.push({ id: 'extra', from: 'g1', to: 'g3' })
    expectRejected(JSON.stringify(twoOut), 'broken wire')
  })

  it('keep graph node settings', () => {
    const { doc, buy } = withGraph()
    const logic = structuredClone(doc.logic!)
    logic.nodes.g2 = { ...logic.nodes.g2, kind: 'Tween' }
    logic.nodes.g2.settings = {
      property: 'Size',
      value: { xs: 1, xo: 0, ys: 1, yo: 0 },
      seconds: 0.5,
      easingStyle: 'Back',
      waitToFinish: true,
    }
    logic.nodes.g3 = { ...logic.nodes.g3, kind: 'SetText', element: buy }
    logic.nodes.g3.settings = { text: 'Thanks!' }
    const withSettings = { ...doc, logic }
    expect(parseProject(serializeProject(withSettings))).toEqual(withSettings)
  })

  it('drop a property they don’t know, and reject broken settings', () => {
    const { doc } = withGraph()
    const data = fileOf(doc)
    data.document.logic.nodes.g2.kind = 'SetProperty'
    data.document.logic.nodes.g2.settings = { property: 'Sparkle', value: 3 }
    const { logic } = parseProject(JSON.stringify(data))
    expect(logic!.nodes.g2.settings).toEqual({})

    data.document.logic.nodes.g2.settings = { property: 'Size', value: 3 }
    expectRejected(JSON.stringify(data), 'broken node')
    data.document.logic.nodes.g2.settings = { seconds: -1 }
    expectRejected(JSON.stringify(data), 'broken node')
    data.document.logic.nodes.g2.settings = { easingStyle: 'Wobbly' }
    expectRejected(JSON.stringify(data), 'broken node')
  })

  it('keep variables and value wires', () => {
    const { doc, buy } = withGraph()
    const logic = structuredClone(doc.logic!)
    logic.variables = {
      v1: { id: 'v1', name: 'coins', type: 'number', initial: 3 },
    }
    logic.nodes.get = {
      id: 'get',
      kind: 'GetVariable',
      at: { x: 0, y: 200 },
      element: null,
      settings: { variable: 'v1' },
    }
    logic.nodes.cmp = {
      id: 'cmp',
      kind: 'Compare',
      at: { x: 200, y: 200 },
      element: null,
      settings: { operator: '>=', b: 10 },
    }
    logic.nodes.set = {
      id: 'set',
      kind: 'SetVariable',
      at: { x: 400, y: 200 },
      element: buy,
      settings: { variable: 'v1', mode: 'change', value: 1 },
    }
    logic.wires.push({
      id: 'vw',
      from: 'get',
      to: 'cmp',
      fromPin: 'value',
      toPin: 'a',
    })
    const saved = { ...doc, logic }
    const opened = parseProject(serializeProject(saved))
    // Set variable takes no element: one in the file is dropped.
    expect(opened.logic!.nodes.set.element).toBeNull()
    opened.logic!.nodes.set.element = buy
    expect(opened).toEqual(saved)
  })

  it('reject a value wire into the wrong type, and broken variables', () => {
    const { doc } = withGraph()
    const data = fileOf(doc)
    data.document.logic.variables = {
      v1: { id: 'v1', name: 'coins', type: 'number', initial: 0 },
    }
    data.document.logic.nodes.get = {
      id: 'get',
      kind: 'GetVariable',
      at: { x: 0, y: 0 },
      element: null,
      settings: { variable: 'v1' },
    }
    data.document.logic.nodes.br = {
      id: 'br',
      kind: 'Branch',
      at: { x: 0, y: 0 },
      element: null,
    }
    const wrongType = structuredClone(data)
    wrongType.document.logic.wires.push({
      id: 'x',
      from: 'get',
      to: 'br',
      fromPin: 'value',
      toPin: 'condition',
    })
    expectRejected(JSON.stringify(wrongType), 'broken wire')

    const badVariable = structuredClone(data)
    badVariable.document.logic.variables.v1.initial = 'zero'
    expectRejected(JSON.stringify(badVariable), 'broken variable')

    // A node pointing at a variable that isn't there just loses it.
    const missing = structuredClone(data)
    missing.document.logic.nodes.get.settings.variable = 'gone'
    expect(
      parseProject(JSON.stringify(missing)).logic!.nodes.get.settings!.variable,
    ).toBeNull()
  })
})

describe('comment boxes in project files', () => {
  it('are kept, and broken ones fail the file', () => {
    const { store } = shopDocument()
    store.getState().addGraphNode('Activated', { x: 0, y: 0 })
    const id = store
      .getState()
      .addComment({ x: 0, y: 0 }, { width: 300, height: 200 })
    const withComment = store.getState().document
    expect(parseProject(serializeProject(withComment))).toEqual(withComment)
    const data = JSON.parse(serializeProject(withComment))
    data.document.logic.comments[id].color = 'plaid'
    expect(() => parseProject(JSON.stringify(data))).toThrow('broken comment')
  })
})

describe('animations in project files', () => {
  it('are kept, keyframes in time order', () => {
    const { doc } = slideInDocument()
    const opened = parseProject(serializeProject(doc))
    expect(opened.animations!.a1.tracks[0].keyframes.map((k) => k.id)).toEqual([
      'k1',
      'k2',
    ])
    expect(opened.animations!.a1.name).toBe('SlideIn')
  })

  it('drop a track for an element that’s gone, and reject broken keyframes', () => {
    const { doc } = slideInDocument()
    const data = JSON.parse(serializeProject(doc))
    data.document.animations.a1.tracks[0].element = 'gone'
    expect(parseProject(JSON.stringify(data)).animations!.a1.tracks).toEqual([])
    const bad = JSON.parse(serializeProject(doc))
    bad.document.animations.a1.tracks[0].keyframes[0].time = -1
    expect(() => parseProject(JSON.stringify(bad))).toThrow('animation')
  })
})

describe('RemoteEvent names in project files', () => {
  it('are kept, and must be text', () => {
    const store = createDocumentStore()
    const tell = store.getState().addGraphNode('FireServer', { x: 0, y: 0 })
    store.getState().updateGraphNodeSettings(tell, { remote: 'BuyItem' })
    const doc = store.getState().document
    expect(parseProject(serializeProject(doc))).toEqual(doc)
    const data = JSON.parse(serializeProject(doc))
    data.document.logic.nodes[tell].settings.remote = 42
    expect(() => parseProject(JSON.stringify(data))).toThrow('broken node')
  })
})

describe('hover and press looks in project files', () => {
  function withLooks() {
    const store = createDocumentStore()
    const id = store
      .getState()
      .addNode(store.getState().document.rootId, 'TextButton')
    store.getState().setStates(id, {
      hover: { BackgroundColor3: { r: 1, g: 0, b: 0 } },
      pressed: { Size: { xs: 0, xo: 190, ys: 0, yo: 45 } },
      seconds: 0.3,
    })
    return { doc: store.getState().document, id }
  }

  it('are kept when saving and opening', () => {
    const { doc } = withLooks()
    expect(parseProject(serializeProject(doc))).toEqual(doc)
  })

  it('skip a property they don’t know, and reject a broken value', () => {
    const { doc, id } = withLooks()
    const data = JSON.parse(serializeProject(doc))
    data.document.nodes[id].states.hover.Sparkle = 1
    expect(parseProject(JSON.stringify(data)).nodes[id].states!.hover).toEqual({
      BackgroundColor3: { r: 1, g: 0, b: 0 },
    })
    data.document.nodes[id].states.hover.BackgroundColor3 = 'red'
    expect(() => parseProject(JSON.stringify(data))).toThrow(
      'broken hover or press looks',
    )
  })
})
