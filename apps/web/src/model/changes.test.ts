import { describe, expect, it } from 'vitest'
import { createDocumentStore } from '../store/documentStore.ts'
import {
  applyChanges,
  applyChecked,
  diffDocuments,
  keepSame,
  readChanges,
} from './changes.ts'
import { ProjectFileError } from './project.ts'
import type { UiDocument } from './types.ts'

// Makes an edit in a fresh store and gives back the document before and
// after, the way the editor would produce them.
function edit(
  setUp: (store: ReturnType<typeof createDocumentStore>) => void,
  change: (store: ReturnType<typeof createDocumentStore>) => void,
) {
  const store = createDocumentStore()
  setUp(store)
  const before = store.getState().document
  change(store)
  return { before, after: store.getState().document, store }
}

// What crossing the network does to a value: written out and read back.
const overTheWire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

// The changes for an edit must turn the old document into the new one.
function expectRoundTrip(before: UiDocument, after: UiDocument) {
  const changes = overTheWire(diffDocuments(before, after))
  expect(applyChecked(before, changes)).toEqual(after)
  return changes
}

describe('diffDocuments', () => {
  it('is empty when nothing changed', () => {
    const { before } = edit(
      () => {},
      () => {},
    )
    expect(diffDocuments(before, before)).toEqual([])
  })

  it('sends one property, not the whole element', () => {
    let id = ''
    const { before, after } = edit(
      (store) => {
        id = store.getState().addNode('root', 'Frame', { ZIndex: 1 })
      },
      (store) => store.getState().updateProps(id, { ZIndex: 5 }),
    )
    expect(diffDocuments(before, after)).toEqual([
      { path: ['nodes', id, 'props', 'ZIndex'], value: 5 },
    ])
  })

  it('sends a value like a colour whole', () => {
    let id = ''
    const { before, after } = edit(
      (store) => {
        id = store.getState().addNode('root', 'Frame')
      },
      (store) =>
        store.getState().updateProps(id, {
          BackgroundColor3: { r: 1, g: 0, b: 0 },
        }),
    )
    expect(diffDocuments(before, after)).toEqual([
      {
        path: ['nodes', id, 'props', 'BackgroundColor3'],
        value: { r: 1, g: 0, b: 0 },
      },
    ])
  })

  it('adds an element, then puts it in its place', () => {
    const { before, after } = edit(
      (store) => {
        store.getState().addNode('root', 'Frame')
      },
      (store) => {
        const id = store.getState().addNode('root', 'TextLabel')
        store.getState().moveNode(id, 'root', 0)
      },
    )
    const changes = expectRoundTrip(before, after)
    expect(changes[0].path[0]).toBe('nodes')
    expect(changes[0].path).toHaveLength(2) // the new element comes first
  })

  it('lists only the top of a deleted branch', () => {
    let outer = ''
    const { before, after } = edit(
      (store) => {
        outer = store.getState().addNode('root', 'Frame')
        const inner = store.getState().addNode(outer, 'Frame')
        store.getState().addNode(inner, 'TextLabel')
      },
      (store) => store.getState().deleteNode(outer),
    )
    const changes = expectRoundTrip(before, after)
    expect(changes.filter((change) => change.value === undefined)).toEqual([
      { path: ['nodes', outer] },
    ])
  })

  it('moves an element into another, keeping the order', () => {
    let a = ''
    let b = ''
    const { before, after } = edit(
      (store) => {
        a = store.getState().addNode('root', 'Frame')
        b = store.getState().addNode('root', 'Frame')
        store.getState().addNode('root', 'Frame')
        store.getState().addNode(b, 'TextLabel')
      },
      (store) => store.getState().moveNode(a, b, 0),
    )
    expectRoundTrip(before, after)
    expect(after.nodes[b].children[0]).toBe(a)
  })

  it('brings back a deleted branch on undo, children in order', () => {
    let outer = ''
    const { before, after } = edit(
      (store) => {
        outer = store.getState().addNode('root', 'Frame')
        store.getState().addNode(outer, 'TextLabel')
        store.getState().addNode(outer, 'TextButton')
        store.getState().addNode(outer, 'Frame')
        store.getState().deleteNode(outer)
      },
      (store) => store.getState().undo(),
    )
    expectRoundTrip(before, after)
    expect(after.nodes[outer].children).toHaveLength(3)
  })

  it('covers modifiers, states, names and the lock', () => {
    let id = ''
    const { before, after } = edit(
      (store) => {
        id = store.getState().addNode('root', 'TextButton')
      },
      (store) => {
        store.getState().addModifier(id, 'UICorner')
        store.getState().renameNode(id, 'Buy')
        store.getState().setLocked(id, true)
        store.getState().setStates(id, {
          hover: { BackgroundColor3: { r: 0, g: 1, b: 0 } },
        })
      },
    )
    expectRoundTrip(before, after)
  })

  it('covers the logic graph and animations', () => {
    let id = ''
    const { before, after } = edit(
      (store) => {
        id = store.getState().addNode('root', 'TextButton')
      },
      (store) => {
        store.getState().addGraphNode('Activated', { x: 10, y: 20 }, id)
        store.getState().addVariable()
        store.getState().addAnimation()
      },
    )
    expectRoundTrip(before, after)
  })

  it('moves a graph node without resending it', () => {
    let node = ''
    const { before, after } = edit(
      (store) => {
        const id = store.getState().addNode('root', 'TextButton')
        node = store.getState().addGraphNode('Activated', { x: 10, y: 20 }, id)
      },
      (store) => store.getState().moveGraphNodes({ [node]: { x: 50, y: 60 } }),
    )
    expect(diffDocuments(before, after)).toEqual([
      { path: ['logic', 'nodes', node, 'at'], value: { x: 50, y: 60 } },
    ])
  })

  it("leaves out which page you're looking at", () => {
    let owner = ''
    let page = ''
    const { before, after } = edit(
      (store) => {
        owner = store.getState().addNode('root', 'Frame')
        store.getState().addModifier(owner, 'UIPageLayout')
        store.getState().addNode(owner, 'Frame')
        page = store.getState().addNode(owner, 'Frame')
      },
      (store) => store.getState().showPage(page),
    )
    expect(after.nodes[owner].shownPage).toBe(page)
    expect(diffDocuments(before, after)).toEqual([])
  })
})

describe('applyChanges', () => {
  function twoFrames() {
    const store = createDocumentStore()
    const a = store.getState().addNode('root', 'Frame')
    const b = store.getState().addNode('root', 'Frame')
    return { doc: store.getState().document, a, b }
  }

  it('leaves the document alone when nothing fits', () => {
    const { doc } = twoFrames()
    const changes = [
      { path: ['nodes', 'gone', 'props', 'ZIndex'], value: 3 },
      { path: ['nodes', 'gone'] },
      { path: ['logic', 'nodes', 'x', 'at'], value: { x: 1, y: 1 } },
    ]
    expect(applyChanges(doc, changes)).toBe(doc)
  })

  it('lets deleting beat editing', () => {
    const { doc, a } = twoFrames()
    const deleted = applyChanges(doc, [{ path: ['nodes', a] }])
    const edited = applyChanges(deleted, [
      { path: ['nodes', a, 'props', 'ZIndex'], value: 3 },
    ])
    expect(edited).toBe(deleted)
    expect(edited.nodes[a]).toBeUndefined()
  })

  it('keeps both of two elements added to one parent at once', () => {
    const mine = createDocumentStore()
    const theirs = createDocumentStore()
    const base = mine.getState().document
    theirs.getState().loadDocument(base)
    const x = mine.getState().addNode('root', 'Frame')
    const y = theirs.getState().addNode('root', 'TextLabel')
    const result = applyChecked(
      mine.getState().document,
      overTheWire(diffDocuments(base, theirs.getState().document)),
    )
    expect([...result.nodes.root.children].sort()).toEqual([x, y].sort())
  })

  it('skips a new element whose parent is gone', () => {
    const { doc, a } = twoFrames()
    const node = { ...doc.nodes[a], id: 'new', parentId: 'gone' }
    expect(applyChanges(doc, [{ path: ['nodes', 'new'], value: node }])).toBe(
      doc,
    )
  })

  it('never puts an element inside itself', () => {
    const store = createDocumentStore()
    const outer = store.getState().addNode('root', 'Frame')
    const inner = store.getState().addNode(outer, 'Frame')
    const doc = store.getState().document
    const changes = [{ path: ['nodes', outer, 'parentId'], value: inner }]
    expect(applyChanges(doc, changes)).toBe(doc)
  })

  it('never deletes or replaces the root', () => {
    const { doc, a } = twoFrames()
    expect(applyChanges(doc, [{ path: ['nodes', 'root'] }])).toBe(doc)
    expect(
      applyChanges(doc, [{ path: ['nodes', 'root'], value: doc.nodes[a] }]),
    ).toBe(doc)
  })

  it('only reorders children: none added, none lost', () => {
    const { doc, a, b } = twoFrames()
    const next = applyChanges(doc, [
      { path: ['nodes', 'root', 'children'], value: [b, 'stranger', b] },
    ])
    expect(next.nodes.root.children).toEqual([b, a])
  })
})

describe('applyChecked', () => {
  it('refuses a value of the wrong shape', () => {
    const store = createDocumentStore()
    const id = store.getState().addNode('root', 'Frame')
    const doc = store.getState().document
    const changes = [{ path: ['nodes', id, 'props', 'Size'], value: 'huge' }]
    expect(() => applyChecked(doc, changes)).toThrow(ProjectFileError)
  })

  it('drops properties Udimo does not know', () => {
    const store = createDocumentStore()
    const id = store.getState().addNode('root', 'Frame')
    const doc = store.getState().document
    const changes = [{ path: ['nodes', id, 'surprise'], value: 'boo' }]
    expect(applyChecked(doc, changes)).toBe(doc)
  })

  it('keeps unchanged elements as the same objects', () => {
    const store = createDocumentStore()
    const a = store.getState().addNode('root', 'Frame')
    const b = store.getState().addNode('root', 'Frame')
    const doc = store.getState().document
    const next = applyChecked(doc, [
      { path: ['nodes', a, 'props', 'ZIndex'], value: 2 },
    ])
    expect(next.nodes[a].props.ZIndex).toBe(2)
    expect(next.nodes[b]).toBe(doc.nodes[b])
    expect(next.nodes.root).toBe(doc.nodes.root)
  })

  it("keeps the page you're looking at", () => {
    const store = createDocumentStore()
    const owner = store.getState().addNode('root', 'Frame')
    store.getState().addModifier(owner, 'UIPageLayout')
    store.getState().addNode(owner, 'Frame')
    const page = store.getState().addNode(owner, 'Frame')
    store.getState().showPage(page)
    const doc = store.getState().document
    const next = applyChecked(doc, [
      { path: ['nodes', page, 'name'], value: 'Second' },
    ])
    expect(next.nodes[owner].shownPage).toBe(page)
    expect(next.nodes[owner]).toBe(doc.nodes[owner])
  })
})

describe('keepSame', () => {
  it('gives back the old object when the data is the same', () => {
    const before = { a: { x: 1 }, b: [1, 2] }
    expect(keepSame(before, { a: { x: 1 }, b: [1, 2] })).toBe(before)
  })

  it('keeps the unchanged parts of a changed object', () => {
    const before = { a: { x: 1 }, b: { y: 2 } }
    const after = keepSame(before, { a: { x: 1 }, b: { y: 3 } })
    expect(after).toEqual({ a: { x: 1 }, b: { y: 3 } })
    expect(after.a).toBe(before.a)
  })
})

describe('readChanges', () => {
  it('reads a list of changes', () => {
    const changes = [
      { path: ['nodes', 'a', 'name'], value: 'Title' },
      { path: ['nodes', 'a'] },
    ]
    expect(readChanges(changes)).toEqual(changes)
  })

  it('refuses anything that is not one', () => {
    expect(readChanges('nodes')).toBeNull()
    expect(readChanges([{ path: 'nodes' }])).toBeNull()
    expect(readChanges([{ path: [] }])).toBeNull()
    expect(readChanges([{ path: ['rootId'], value: 'x' }])).toBeNull()
    expect(readChanges([{ path: ['nodes'], value: {} }])).toBeNull()
  })

  it('refuses an address that could tamper with an object', () => {
    expect(
      readChanges([{ path: ['nodes', '__proto__'], value: {} }]),
    ).toBeNull()
    expect(
      readChanges([{ path: ['nodes', 'a', 'constructor'], value: 1 }]),
    ).toBeNull()
  })
})
