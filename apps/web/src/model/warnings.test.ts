import { describe, expect, it } from 'vitest'
import {
  createDocumentStore,
  type ElementClassName,
} from '../store/documentStore.ts'
import type { Props } from './types.ts'
import { exportWarnings, type MeasureText } from './warnings.ts'

// A document with one element in it, positioned well inside every screen
// and away from the top bar, unless `props` says otherwise.
function setup(className: ElementClassName = 'Frame', props: Props = {}) {
  const store = createDocumentStore()
  const root = store.getState().document.rootId
  const id = store.getState().addNode(root, className, {
    Position: { xs: 0, xo: 100, ys: 0, yo: 100 },
    ...props,
  })
  return {
    store,
    root,
    id,
    warnings: () => exportWarnings(store.getState().document),
  }
}

const messages = (list: { message: string }[]) => list.map((w) => w.message)

describe('exportWarnings', () => {
  it('notes an empty ScreenGui', () => {
    const store = createDocumentStore()
    expect(messages(exportWarnings(store.getState().document))).toEqual([
      'Nothing to export yet: the ScreenGui is empty',
    ])
  })

  it('has nothing to say about a plain, well-placed Frame', () => {
    expect(setup().warnings()).toEqual([])
  })

  describe('images', () => {
    it("warns about Studio's placeholder, no image, or a bad ID", () => {
      expect(messages(setup('ImageLabel').warnings())[0]).toContain(
        'placeholder',
      )
      expect(
        messages(setup('ImageLabel', { Image: '' }).warnings())[0],
      ).toContain('no asset ID')
      expect(
        messages(
          setup('ImageLabel', { Image: 'my-picture.png' }).warnings(),
        )[0],
      ).toContain('doesn’t look like a Roblox image ID')
    })

    it('is happy with an asset ID or a Roblox link', () => {
      expect(setup('ImageLabel', { Image: '123456' }).warnings()).toEqual([])
      expect(
        setup('ImageLabel', {
          Image: 'https://create.roblox.com/store/asset/99/Icon',
        }).warnings(),
      ).toEqual([])
    })
  })

  describe('text that does not fit', () => {
    // Pretend every character is exactly 10px wide, whatever the size.
    const tenPerChar: MeasureText = (text) => text.length * 10

    it('names the devices where it overflows', () => {
      // 10% of the screen wide: 192px on desktop, 102px on tablet, 84px on phone.
      const { store } = setup('TextLabel', {
        Size: { xs: 0.1, xo: 0, ys: 0, yo: 50 },
        Text: 'fifteen letters', // 150px
      })
      const [warning] = exportWarnings(store.getState().document, tenPerChar)
      expect(warning.message).toBe(
        'May overflow on tablet and phone at TextSize 14',
      )
      expect(warning.path).toBe('TextLabel')
      expect(warning.level).toBe('warning')
      expect(warning.devices).toEqual(['tablet', 'phone']) // to preview there
    })

    it('counts lines against the height', () => {
      const { store } = setup('TextLabel', {
        Size: { xs: 0, xo: 400, ys: 0, yo: 30 },
        Text: 'one\ntwo', // two lines of TextSize 20 = 40px tall
        TextSize: 20,
      })
      expect(
        exportWarnings(store.getState().document, tenPerChar),
      ).toHaveLength(1)
    })

    it('wraps TextWrapped text before measuring it', () => {
      // "aaaa bbbb cccc": 140px on one line. Wrapped in 100px: two lines
      // ("aaaa bbbb" is 90px), 2 × 14 = 28px tall, in a 30px box: fits.
      const box = { Size: { xs: 0, xo: 100, ys: 0, yo: 30 } }
      const wrapped = setup('TextLabel', {
        ...box,
        Text: 'aaaa bbbb cccc',
        TextWrapped: true,
      })
      expect(
        exportWarnings(wrapped.store.getState().document, tenPerChar),
      ).toEqual([])
      // Not wrapped, it runs past the side.
      const unwrapped = setup('TextLabel', { ...box, Text: 'aaaa bbbb cccc' })
      expect(
        exportWarnings(unwrapped.store.getState().document, tenPerChar),
      ).toHaveLength(1)
    })

    it('spaces lines by LineHeight', () => {
      // One line of 20px at LineHeight 2 is 40px tall: more than 30.
      const { store } = setup('TextLabel', {
        Size: { xs: 0, xo: 400, ys: 0, yo: 30 },
        TextSize: 20,
        LineHeight: 2,
      })
      expect(
        exportWarnings(store.getState().document, tenPerChar),
      ).toHaveLength(1)
    })

    it('doesn’t count RichText tags', () => {
      // "<b>hi</b>" shows "hi": 20px, in a 50px box.
      const { store } = setup('TextLabel', {
        Size: { xs: 0, xo: 50, ys: 0, yo: 30 },
        Text: '<b>hi</b>',
        RichText: true,
      })
      expect(exportWarnings(store.getState().document, tenPerChar)).toEqual([])
    })

    it('leaves TextTruncate text alone: it’s cut off on purpose', () => {
      const { store } = setup('TextLabel', {
        Size: { xs: 0, xo: 20, ys: 0, yo: 20 },
        Text: 'far too long for this box',
        TextTruncate: 'AtEnd',
      })
      expect(exportWarnings(store.getState().document, tenPerChar)).toEqual([])
    })

    it('trusts TextScaled to fit', () => {
      const { store } = setup('TextLabel', {
        Size: { xs: 0, xo: 20, ys: 0, yo: 20 },
        Text: 'far too long for this box',
        TextScaled: true,
      })
      expect(exportWarnings(store.getState().document, tenPerChar)).toEqual([])
    })
  })

  describe('elements off the screen', () => {
    it('names the devices where an element goes past the edge', () => {
      // 1000 to 1200px from the left: fine on desktop (1920), not on smaller screens.
      const { warnings } = setup('Frame', {
        Position: { xs: 0, xo: 1000, ys: 0, yo: 100 },
        Size: { xs: 0, xo: 200, ys: 0, yo: 100 },
      })
      expect(messages(warnings())).toEqual([
        'Goes off-screen on tablet and phone',
      ])
    })

    it('only reports the outermost element, and not ScrollingFrame contents', () => {
      const { store, id } = setup('Frame', {
        Position: { xs: 0, xo: 1000, ys: 0, yo: 100 },
        Size: { xs: 0, xo: 200, ys: 0, yo: 100 },
      })
      store.getState().addNode(id, 'Frame') // moves with its parent
      const scroller = store
        .getState()
        .addNode(store.getState().document.rootId, 'ScrollingFrame', {
          Position: { xs: 0, xo: 100, ys: 0, yo: 100 },
        })
      store.getState().renameNode(scroller, 'List')
      store.getState().addNode(scroller, 'Frame', {
        Position: { xs: 0, xo: 0, ys: 0, yo: 5000 }, // far down, but it scrolls
      })
      const offScreen = exportWarnings(store.getState().document).filter((w) =>
        w.key.startsWith('offscreen:'),
      )
      expect(offScreen.map((w) => w.nodeId)).toEqual([id])
    })
  })

  describe('page layouts', () => {
    // A 500 × 200 Frame with a UIPageLayout and two full-size pages: the
    // second waits to the right of the first.
    function book(props: Props = {}) {
      const result = setup('Frame', {
        Size: { xs: 0, xo: 500, ys: 0, yo: 200 },
        ...props,
      })
      const { store, id } = result
      store.getState().addModifier(id, 'UIPageLayout')
      const full = { Size: { xs: 1, xo: 0, ys: 1, yo: 0 } }
      for (const name of ['Shop', 'Bag']) {
        const page = store.getState().addNode(id, 'Frame', full)
        store.getState().renameNode(page, name)
      }
      return result
    }

    it('says to clip the other pages, without calling them off-screen', () => {
      // On the phone (844 wide) the second page (600 to 1100 px) is past the edge,
      // but it's a page waiting to be turned to, not a mistake.
      expect(messages(book().warnings())).toEqual([
        'Its other pages show beside the current one: turn on ClipsDescendants to show one page at a time',
      ])
    })

    it('has nothing to say once ClipsDescendants is on', () => {
      expect(book({ ClipsDescendants: true }).warnings()).toEqual([])
    })

    it('says nothing about a page layout with one page', () => {
      const { store, id, warnings } = setup()
      store.getState().addModifier(id, 'UIPageLayout')
      store.getState().addNode(id, 'Frame')
      expect(warnings()).toEqual([])
    })
  })

  describe('flex items', () => {
    it('notes a UIFlexItem whose parent has no UIListLayout', () => {
      const { store, id, warnings } = setup()
      store.getState().addModifier(id, 'UIFlexItem')
      expect(messages(warnings())).toEqual([
        'Its UIFlexItem does nothing: only a parent with a UIListLayout uses it',
      ])
    })

    it('says nothing when the parent has a UIListLayout', () => {
      const { store, id, warnings } = setup()
      store.getState().addModifier(id, 'UIListLayout')
      const child = store.getState().addNode(id, 'Frame')
      store.getState().addModifier(child, 'UIFlexItem')
      expect(warnings()).toEqual([])
    })
  })

  describe("Roblox's top bar", () => {
    it('notes top-level elements in the top strip', () => {
      const [note] = setup('Frame', {
        Position: { xs: 0, xo: 24, ys: 0, yo: 24 },
      }).warnings()
      expect(note.level).toBe('info')
      expect(note.message).toContain('In the top 58 px')
      expect(note.path).toBe('Frame')
    })

    it('ignores hidden elements', () => {
      const { warnings } = setup('Frame', {
        Position: { xs: 0, xo: 24, ys: 0, yo: 24 },
        Visible: false,
      })
      expect(warnings()).toEqual([])
    })
  })

  it('merges identical warnings into one, with a count', () => {
    const { store, root } = setup('ImageLabel')
    store.getState().addNode(root, 'ImageLabel', {
      Position: { xs: 0, xo: 300, ys: 0, yo: 100 },
    })
    const placeholder = exportWarnings(store.getState().document).filter((w) =>
      w.key.startsWith('image:'),
    )
    expect(placeholder).toHaveLength(1)
    expect(placeholder[0].message).toMatch(/\(×2\)$/)
  })

  describe('duplicate names', () => {
    it('notes siblings that share a name', () => {
      const { store, root } = setup('Frame')
      store.getState().addNode(root, 'Frame', {
        Position: { xs: 0, xo: 300, ys: 0, yo: 100 },
      })
      expect(messages(exportWarnings(store.getState().document))).toEqual([
        '2 children called “Frame”; scripts can’t tell them apart',
      ])
    })

    it('warns when the logic graph uses one of them', () => {
      const { store, root, id } = setup('Frame')
      store.getState().addNode(root, 'Frame', {
        Position: { xs: 0, xo: 300, ys: 0, yo: 100 },
      })
      const show = store.getState().addGraphNode('Show', { x: 0, y: 0 })
      store.getState().setGraphNodeElement(show, id)
      const [warning] = exportWarnings(store.getState().document)
      expect(warning).toMatchObject({
        level: 'warning',
        nodeId: id,
        message:
          '2 children called “Frame”; the logic graph’s script may find the wrong one',
      })
    })
  })

  describe('the logic graph', () => {
    it('lists graph nodes left out of the script, linked to the node', () => {
      const { store, id } = setup('Frame')
      const { addGraphNode, setGraphNodeElement, deleteNode } = store.getState()
      const empty = addGraphNode('Show', { x: 0, y: 0 })
      const gone = addGraphNode('Hide', { x: 0, y: 100 })
      setGraphNodeElement(gone, id)
      // Something stays, so the screen isn't empty (that has its own note).
      store.getState().addNode(store.getState().document.rootId, 'TextLabel', {
        Position: { xs: 0, xo: 100, ys: 0, yo: 300 },
      })
      deleteNode(id)
      const warnings = exportWarnings(store.getState().document)
      expect(warnings.filter((w) => w.graphNodeId)).toEqual([
        {
          key: `logic:${empty}`,
          nodeId: null,
          graphNodeId: empty,
          level: 'warning',
          message:
            '“Show” in the logic graph has no element yet; it’s left out of the script',
        },
        {
          key: `logic:${gone}`,
          nodeId: null,
          graphNodeId: gone,
          level: 'warning',
          message:
            '“Hide” in the logic graph uses an element that was deleted; it’s left out of the script',
        },
      ])
    })

    it('says when a property action has a property its element lacks', () => {
      const { store, id } = setup('Frame')
      const doc = store.getState().document
      const warnings = exportWarnings({
        ...doc,
        logic: {
          nodes: {
            g1: {
              id: 'g1',
              kind: 'Tween',
              at: { x: 0, y: 0 },
              element: id,
              settings: { property: 'TextColor3' },
            },
          },
          wires: [],
        },
      })
      expect(messages(warnings)).toEqual([
        '“Tween” in the logic graph: a Frame has no TextColor3; it’s left out of the script',
      ])
    })

    it('notes which RemoteEvents to add in Studio', () => {
      const { store } = setup('Frame')
      const tell = store.getState().addGraphNode('FireServer', { x: 0, y: 0 })
      store.getState().updateGraphNodeSettings(tell, { remote: 'BuyItem' })
      const note = exportWarnings(store.getState().document).find(
        (w) => w.key === 'remotes',
      )
      expect(note).toMatchObject({ level: 'info' })
      expect(note!.message).toContain('“BuyItem” in ReplicatedStorage')
    })

    it('says when an event needs a button', () => {
      const { store, id } = setup('Frame')
      const doc = store.getState().document
      const warnings = exportWarnings({
        ...doc,
        logic: {
          nodes: {
            g1: {
              id: 'g1',
              kind: 'Activated',
              at: { x: 0, y: 0 },
              element: id,
            },
          },
          wires: [],
        },
      })
      expect(messages(warnings)).toEqual([
        '“When pressed” in the logic graph needs a button (TextButton or ImageButton); it’s left out of the script',
      ])
    })
  })
})

describe('a previewed picture', () => {
  it('says which file still needs uploading', () => {
    const { store, id, warnings } = setup('ImageLabel')
    store.getState().setPreviewImage(id, {
      key: 'pet',
      image: {
        name: 'pet.png',
        dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        width: 64,
        height: 32,
      },
    })
    expect(warnings().map((w) => w.message)).toContain(
      'Previews “pet.png”, which isn’t on Roblox yet; upload it and paste its asset ID',
    )
    // With an asset ID pasted, it's ready.
    store.getState().updateProps(id, { Image: 'rbxassetid://123' })
    expect(warnings().some((w) => w.message.includes('pet.png'))).toBe(false)
  })
})

describe('pathOf', () => {
  it('names an element the way a script reaches it', () => {
    const store = createDocumentStore()
    const { addNode, renameNode } = store.getState()
    const rootId = store.getState().document.rootId
    const items = addNode(rootId, 'Frame')
    renameNode(items, 'Items')
    const card = addNode(items, 'Frame')
    renameNode(card, 'PotionCard')
    const icon = addNode(card, 'ImageLabel')
    renameNode(icon, 'Icon')
    const [warning] = exportWarnings(store.getState().document).filter((w) =>
      w.key.startsWith('image:'),
    )
    expect(warning.path).toBe('Items.PotionCard.Icon')
  })
})
