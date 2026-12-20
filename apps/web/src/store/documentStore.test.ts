import { describe, expect, it } from 'vitest'
import { applyChecked, type Change } from '../model/changes.ts'
import type { UiDocument } from '../model/types.ts'
import { copyGraphItems } from '../model/graphClipboard.ts'
import { createDocumentStore } from './documentStore.ts'

// Checks the rule every document must follow: each node's parentId and its
// parent's children list agree, and every node can be reached from the root.
function expectConsistent(doc: UiDocument) {
  const root = doc.nodes[doc.rootId]
  expect(root.parentId).toBeNull()

  const reached = new Set<string>()
  const queue = [doc.rootId]
  while (queue.length > 0) {
    const node = doc.nodes[queue.shift()!]
    expect(reached.has(node.id)).toBe(false) // no node listed twice
    reached.add(node.id)
    for (const childId of node.children) {
      expect(doc.nodes[childId]?.parentId).toBe(node.id)
      queue.push(childId)
    }
  }
  expect(reached.size).toBe(Object.keys(doc.nodes).length) // nothing orphaned
}

// A fresh store for each test, plus shortcuts to its actions and document.
function setup() {
  const store = createDocumentStore()
  const actions = store.getState()
  const doc = () => store.getState().document
  const selection = () => store.getState().selection
  const rootId = doc().rootId
  return { actions, doc, selection, rootId }
}

describe('document store', () => {
  it('starts with only a ScreenGui root', () => {
    const { doc, rootId } = setup()
    expect(Object.keys(doc().nodes)).toEqual([rootId])
    expect(doc().nodes[rootId].className).toBe('ScreenGui')
  })

  it('loadDocument replaces the whole document', () => {
    const { actions, doc } = setup()
    const other = createDocumentStore()
    other.getState().addNode(other.getState().document.rootId, 'Frame')

    actions.loadDocument(other.getState().document)
    expect(doc()).toEqual(other.getState().document)
  })

  describe('addNode', () => {
    it('adds a child named after its class and returns its id', () => {
      const { actions, doc, rootId } = setup()
      const id = actions.addNode(rootId, 'Frame', {
        Size: { xs: 0.5, xo: 0, ys: 0.5, yo: 0 },
      })

      const node = doc().nodes[id]
      expect(node.className).toBe('Frame')
      expect(node.name).toBe('Frame')
      expect(node.parentId).toBe(rootId)
      expect(node.props.Size).toEqual({ xs: 0.5, xo: 0, ys: 0.5, yo: 0 })
      expect(doc().nodes[rootId].children).toEqual([id])
      expectConsistent(doc())
    })

    it('keeps children in the order they were added', () => {
      const { actions, doc, rootId } = setup()
      const a = actions.addNode(rootId, 'Frame')
      const b = actions.addNode(rootId, 'TextLabel')
      expect(doc().nodes[rootId].children).toEqual([a, b])
    })

    it('throws for a missing parent and changes nothing', () => {
      const { actions, doc } = setup()
      const before = doc()
      expect(() => actions.addNode('nope', 'Frame')).toThrow('No node')
      expect(doc()).toBe(before)
    })
  })

  it('renameNode changes the name', () => {
    const { actions, doc, rootId } = setup()
    const id = actions.addNode(rootId, 'Frame')
    actions.renameNode(id, 'Window')
    expect(doc().nodes[id].name).toBe('Window')
  })

  it('updateProps merges props, and undefined removes one', () => {
    const { actions, doc, rootId } = setup()
    const id = actions.addNode(rootId, 'TextLabel', {
      Text: 'Hi',
      TextSize: 14,
    })

    actions.updateProps(id, { TextSize: 24, Visible: false })
    expect(doc().nodes[id].props).toEqual({
      Text: 'Hi',
      TextSize: 24,
      Visible: false,
    })

    actions.updateProps(id, { Text: undefined })
    expect(doc().nodes[id].props).toEqual({ TextSize: 24, Visible: false })
  })

  describe('moveNode', () => {
    it('moves a node to a new parent', () => {
      const { actions, doc, rootId } = setup()
      const window = actions.addNode(rootId, 'Frame')
      const label = actions.addNode(rootId, 'TextLabel')

      actions.moveNode(label, window)
      expect(doc().nodes[label].parentId).toBe(window)
      expect(doc().nodes[window].children).toEqual([label])
      expect(doc().nodes[rootId].children).toEqual([window])
      expectConsistent(doc())
    })

    it('reorders within the same parent', () => {
      const { actions, doc, rootId } = setup()
      const a = actions.addNode(rootId, 'Frame')
      const b = actions.addNode(rootId, 'Frame')
      const c = actions.addNode(rootId, 'Frame')

      actions.moveNode(c, rootId, 0)
      expect(doc().nodes[rootId].children).toEqual([c, a, b])
      expectConsistent(doc())
    })

    it('refuses to move a node into its own child', () => {
      const { actions, doc, rootId } = setup()
      const outer = actions.addNode(rootId, 'Frame')
      const inner = actions.addNode(outer, 'Frame')
      const before = doc()

      expect(() => actions.moveNode(outer, inner)).toThrow('into itself')
      expect(() => actions.moveNode(outer, outer)).toThrow('into itself')
      expect(doc()).toBe(before)
    })

    it('refuses to move the root', () => {
      const { actions, rootId } = setup()
      const frame = actions.addNode(rootId, 'Frame')
      expect(() => actions.moveNode(rootId, frame)).toThrow('root')
    })
  })

  describe('setLocked', () => {
    it('locks, and unlocking removes the field', () => {
      const { actions, doc, rootId } = setup()
      const frame = actions.addNode(rootId, 'Frame')

      actions.setLocked(frame, true)
      expect(doc().nodes[frame].locked).toBe(true)

      actions.setLocked(frame, false)
      expect('locked' in doc().nodes[frame]).toBe(false)
    })

    it('is undoable, and unlocking an unlocked element saves no step', () => {
      const { actions, doc, rootId } = setup()
      const frame = actions.addNode(rootId, 'Frame')
      const before = doc()

      actions.setLocked(frame, false) // already unlocked: nothing to undo
      actions.setLocked(frame, true)
      actions.undo()
      expect(doc()).toBe(before)
    })
  })

  describe('modifiers', () => {
    it('adds, updates and removes a modifier', () => {
      const { actions, doc, rootId } = setup()
      const frame = actions.addNode(rootId, 'Frame')

      actions.addModifier(frame, 'UICorner')
      expect(doc().nodes[frame].modifiers).toEqual({ UICorner: {} })

      actions.updateModifier(frame, 'UICorner', {
        CornerRadius: { s: 0, o: 12 },
      })
      expect(doc().nodes[frame].modifiers?.UICorner?.CornerRadius?.o).toBe(12)

      actions.removeModifier(frame, 'UICorner')
      expect('modifiers' in doc().nodes[frame]).toBe(false) // tidied away
    })

    it('saves no undo step for adding a modifier that is already on', () => {
      const { actions, doc, rootId } = setup()
      const frame = actions.addNode(rootId, 'Frame')
      actions.addModifier(frame, 'UIStroke')
      actions.updateModifier(frame, 'UIStroke', { Thickness: 4 })
      const before = doc()

      actions.addModifier(frame, 'UIStroke') // keeps Thickness 4
      expect(doc()).toBe(before)
      actions.undo()
      expect(doc().nodes[frame].modifiers?.UIStroke).toEqual({})
    })

    it('refuses to update a modifier the element does not have', () => {
      const { actions, rootId } = setup()
      const frame = actions.addNode(rootId, 'Frame')
      expect(() =>
        actions.updateModifier(frame, 'UIStroke', { Thickness: 2 }),
      ).toThrow('no UIStroke')
    })

    it('keeps one layout per element: a new one replaces the old', () => {
      const { actions, doc, rootId } = setup()
      const frame = actions.addNode(rootId, 'Frame')
      actions.addModifier(frame, 'UIListLayout')
      actions.addModifier(frame, 'UICorner')
      actions.addModifier(frame, 'UIGridLayout')
      expect(Object.keys(doc().nodes[frame].modifiers ?? {}).sort()).toEqual([
        'UICorner',
        'UIGridLayout',
      ])
      actions.addModifier(frame, 'UIPageLayout')
      expect(Object.keys(doc().nodes[frame].modifiers ?? {}).sort()).toEqual([
        'UICorner',
        'UIPageLayout',
      ])
    })

    it('refuses modifiers on the ScreenGui', () => {
      const { actions, rootId } = setup()
      expect(() => actions.addModifier(rootId, 'UICorner')).toThrow('root')
    })
  })

  describe('deleteNode', () => {
    it('deletes a node and everything inside it', () => {
      const { actions, doc, rootId } = setup()
      const keep = actions.addNode(rootId, 'Frame')
      const window = actions.addNode(rootId, 'Frame')
      const header = actions.addNode(window, 'Frame')
      actions.addNode(header, 'TextLabel')

      actions.deleteNode(window)
      expect(Object.keys(doc().nodes).sort()).toEqual([keep, rootId].sort())
      expect(doc().nodes[rootId].children).toEqual([keep])
      expectConsistent(doc())
    })

    it('refuses to delete the root', () => {
      const { actions, rootId } = setup()
      expect(() => actions.deleteNode(rootId)).toThrow('root')
    })
  })

  it('never edits the old document in place (Immer makes a new one)', () => {
    const { actions, doc, rootId } = setup()
    const before = doc()
    actions.addNode(rootId, 'Frame')

    expect(doc()).not.toBe(before)
    expect(before.nodes[rootId].children).toEqual([])
  })

  describe('selection', () => {
    it('starts empty', () => {
      expect(setup().selection()).toEqual([])
    })

    it('select replaces the selection', () => {
      const { actions, selection, rootId } = setup()
      const a = actions.addNode(rootId, 'Frame')
      const b = actions.addNode(rootId, 'Frame')
      actions.select(a)
      actions.select(b)
      expect(selection()).toEqual([b])
    })

    it('additive select adds, and removes if already selected', () => {
      const { actions, selection, rootId } = setup()
      const a = actions.addNode(rootId, 'Frame')
      const b = actions.addNode(rootId, 'Frame')
      actions.select(a)
      actions.select(b, true)
      expect(selection()).toEqual([a, b])
      actions.select(a, true)
      expect(selection()).toEqual([b])
    })

    it('setSelection replaces it, dropping repeats', () => {
      const { actions, selection, rootId } = setup()
      const a = actions.addNode(rootId, 'Frame')
      const b = actions.addNode(rootId, 'Frame')
      actions.select(a)
      actions.setSelection([b, a, b])
      expect(selection()).toEqual([b, a])
      actions.setSelection([])
      expect(selection()).toEqual([])
    })

    it('setSelection refuses the root and unknown ids', () => {
      const { actions, selection, rootId } = setup()
      const a = actions.addNode(rootId, 'Frame')
      actions.select(a)
      expect(() => actions.setSelection([rootId])).toThrow('root')
      expect(() => actions.setSelection(['nope'])).toThrow('No node')
      expect(selection()).toEqual([a])
    })

    it('clearSelection empties it', () => {
      const { actions, selection, rootId } = setup()
      actions.select(actions.addNode(rootId, 'Frame'))
      actions.clearSelection()
      expect(selection()).toEqual([])
    })

    it('refuses the root and unknown ids', () => {
      const { actions, rootId } = setup()
      expect(() => actions.select(rootId)).toThrow('root')
      expect(() => actions.select('nope')).toThrow('No node')
    })

    it('deleting a node also unselects it and its children', () => {
      const { actions, selection, rootId } = setup()
      const keep = actions.addNode(rootId, 'Frame')
      const parent = actions.addNode(rootId, 'Frame')
      const child = actions.addNode(parent, 'Frame')
      actions.select(keep)
      actions.select(child, true)

      actions.deleteNode(parent)
      expect(selection()).toEqual([keep])
    })

    it('loadDocument clears it', () => {
      const { actions, selection, rootId } = setup()
      actions.select(actions.addNode(rootId, 'Frame'))
      actions.loadDocument(createDocumentStore().getState().document)
      expect(selection()).toEqual([])
    })
  })

  describe('undo and redo', () => {
    it('undo reverts the last edit, redo puts it back', () => {
      const { actions, doc, rootId } = setup()
      const id = actions.addNode(rootId, 'Frame')
      actions.renameNode(id, 'Window')

      actions.undo()
      expect(doc().nodes[id].name).toBe('Frame')
      actions.undo()
      expect(doc().nodes[id]).toBeUndefined()

      actions.redo()
      actions.redo()
      expect(doc().nodes[id].name).toBe('Window')
      expectConsistent(doc())
    })

    it('undo and redo do nothing when there is nothing to do', () => {
      const { actions, doc } = setup()
      const before = doc()
      actions.undo()
      actions.redo()
      expect(doc()).toBe(before)
    })

    it('a new edit after undo clears redo', () => {
      const { actions, doc, rootId } = setup()
      const id = actions.addNode(rootId, 'Frame')
      actions.renameNode(id, 'A')
      actions.undo()
      actions.renameNode(id, 'B')

      actions.redo() // nothing to redo: 'A' is gone for good
      expect(doc().nodes[id].name).toBe('B')
    })

    it('skips edits that change nothing', () => {
      const { actions, doc, rootId } = setup()
      const id = actions.addNode(rootId, 'TextLabel', { TextSize: 20 })
      actions.renameNode(id, 'TextLabel') // same name
      actions.updateProps(id, { TextSize: 20 }) // same value

      actions.undo() // undoes the addNode, not a no-op
      expect(doc().nodes[id]).toBeUndefined()
    })

    it('a failed edit saves no undo step', () => {
      const { actions, doc, rootId } = setup()
      const id = actions.addNode(rootId, 'Frame')
      expect(() => actions.deleteNode(rootId)).toThrow()

      actions.undo() // undoes the addNode
      expect(doc().nodes[id]).toBeUndefined()
    })

    it('a group of edits is undone in one step', () => {
      const { actions, doc, rootId } = setup()
      const id = actions.addNode(rootId, 'Frame')

      actions.beginGroup()
      for (let x = 1; x <= 5; x++) {
        actions.updateProps(id, { Position: { xs: 0, xo: x, ys: 0, yo: 0 } })
      }
      actions.endGroup()
      expect(doc().nodes[id].props.Position?.xo).toBe(5)

      actions.undo()
      expect(doc().nodes[id].props.Position).toBeUndefined()
      actions.redo()
      expect(doc().nodes[id].props.Position?.xo).toBe(5)
    })

    it('a group that changed nothing saves no step', () => {
      const { actions, doc, rootId } = setup()
      const id = actions.addNode(rootId, 'Frame')
      actions.beginGroup()
      actions.endGroup()

      actions.undo() // undoes the addNode
      expect(doc().nodes[id]).toBeUndefined()
    })

    it('unselects elements that undo removes', () => {
      const { actions, selection, rootId } = setup()
      const id = actions.addNode(rootId, 'Frame')
      actions.select(id)
      actions.undo()
      expect(selection()).toEqual([])
    })

    it('selecting is not an undo step', () => {
      const { actions, doc, rootId } = setup()
      const id = actions.addNode(rootId, 'Frame')
      actions.select(id)
      actions.clearSelection()

      actions.undo() // undoes the addNode
      expect(doc().nodes[id]).toBeUndefined()
    })

    it('loadDocument clears the history', () => {
      const { actions, doc, rootId } = setup()
      actions.addNode(rootId, 'Frame')
      const fresh = createDocumentStore().getState().document
      actions.loadDocument(fresh)

      actions.undo()
      expect(doc()).toBe(fresh)
    })
  })
})

describe('the logic graph', () => {
  function setup() {
    const store = createDocumentStore()
    const s = () => store.getState()
    const pressed = s().addGraphNode('Activated', { x: 0, y: 0 })
    const show = s().addGraphNode('Show', { x: 200, y: 0 })
    const hide = s().addGraphNode('Hide', { x: 400, y: 0 })
    return { store, s, pressed, show, hide }
  }

  it('adds graph nodes, one undo step each', () => {
    const { s, pressed } = setup()
    expect(s().document.logic!.nodes[pressed]).toMatchObject({
      kind: 'Activated',
      element: null,
    })
    expect(s().past).toHaveLength(3)
    s().undo()
    s().undo()
    s().undo()
    expect(s().document.logic).toBeUndefined()
  })

  it('wires graph nodes, a new wire out replacing the old one', () => {
    const { s, pressed, show, hide } = setup()
    expect(s().connectGraphNodes(pressed, show)).toBe(true)
    expect(s().connectGraphNodes(pressed, hide)).toBe(true)
    expect(s().document.logic!.wires.map((w) => [w.from, w.to])).toEqual([
      [pressed, hide],
    ])
  })

  it('refuses a wire canConnect refuses, saving no undo step', () => {
    const { s, pressed, show } = setup()
    const steps = s().past.length
    expect(s().connectGraphNodes(show, pressed)).toBe(false)
    expect(s().past).toHaveLength(steps)
  })

  it('moves graph nodes, skipping moves that go nowhere', () => {
    const { s, show } = setup()
    const steps = s().past.length
    s().moveGraphNodes({ [show]: { x: 200, y: 0 } })
    expect(s().past).toHaveLength(steps)
    s().moveGraphNodes({ [show]: { x: 250, y: 40 } })
    expect(s().document.logic!.nodes[show].at).toEqual({ x: 250, y: 40 })
  })

  it('deletes graph nodes with their wires, and an emptied graph', () => {
    const { s, pressed, show, hide } = setup()
    s().connectGraphNodes(pressed, show)
    s().connectGraphNodes(show, hide)
    s().deleteGraphItems([show], [])
    expect(Object.keys(s().document.logic!.nodes)).toEqual([pressed, hide])
    expect(s().document.logic!.wires).toEqual([])
    s().deleteGraphItems([pressed, hide], [])
    expect(s().document.logic).toBeUndefined()
  })

  it('deletes a wire on its own', () => {
    const { s, pressed, show } = setup()
    s().connectGraphNodes(pressed, show)
    const [wire] = s().document.logic!.wires
    s().deleteGraphItems([], [wire.id])
    expect(s().document.logic!.wires).toEqual([])
    // Deleting nothing saves no step.
    const steps = s().past.length
    s().deleteGraphItems([], ['gone'])
    expect(s().past).toHaveLength(steps)
  })

  it('points a graph node at an element it can use, as one undo step', () => {
    const { s, pressed, show } = setup()
    const root = s().document.rootId
    const frame = s().addNode(root, 'Frame')
    const button = s().addNode(root, 'TextButton')
    const steps = s().past.length
    expect(s().setGraphNodeElement(show, frame)).toBe(true)
    expect(s().document.logic!.nodes[show].element).toBe(frame)
    expect(s().past).toHaveLength(steps + 1)
    // The same element again saves no step.
    expect(s().setGraphNodeElement(show, frame)).toBe(true)
    expect(s().past).toHaveLength(steps + 1)
    // "When pressed" takes a button, not a Frame or the ScreenGui.
    expect(s().setGraphNodeElement(pressed, frame)).toBe(false)
    expect(s().setGraphNodeElement(show, root)).toBe(false)
    expect(s().setGraphNodeElement(pressed, button)).toBe(true)
    s().undo()
    expect(s().document.logic!.nodes[pressed].element).toBeNull()
  })

  it('keeps a reference to a deleted element, so undo brings it back', () => {
    const { s, show } = setup()
    const frame = s().addNode(s().document.rootId, 'Frame')
    s().setGraphNodeElement(show, frame)
    s().deleteNode(frame)
    expect(s().document.logic!.nodes[show].element).toBe(frame)
    s().undo()
    expect(s().document.nodes[frame]).toBeDefined()
  })

  it('changes a node’s settings, one undo step, none if nothing changes', () => {
    const { s } = setup()
    const wait = s().addGraphNode('Wait', { x: 0, y: 200 })
    const steps = s().past.length
    s().updateGraphNodeSettings(wait, { seconds: 2 })
    expect(s().document.logic!.nodes[wait].settings).toEqual({ seconds: 2 })
    expect(s().past).toHaveLength(steps + 1)
    s().updateGraphNodeSettings(wait, { seconds: 2 })
    expect(s().past).toHaveLength(steps + 1)
  })

  it('starts a picked property at the element’s current value', () => {
    const { s } = setup()
    const frame = s().addNode(s().document.rootId, 'Frame', {
      Position: { xs: 0.5, xo: 0, ys: 0.5, yo: 0 },
    })
    const tween = s().addGraphNode('Tween', { x: 0, y: 200 }, frame)
    s().setGraphNodeProperty(tween, 'Position')
    expect(s().document.logic!.nodes[tween].settings).toEqual({
      property: 'Position',
      value: { xs: 0.5, xo: 0, ys: 0.5, yo: 0 },
    })
  })

  it('clears a property the new element doesn’t have', () => {
    const { s } = setup()
    const root = s().document.rootId
    const label = s().addNode(root, 'TextLabel')
    const frame = s().addNode(root, 'Frame')
    const set = s().addGraphNode('SetProperty', { x: 0, y: 200 }, label)
    s().setGraphNodeProperty(set, 'TextColor3')
    s().setGraphNodeElement(set, frame)
    expect(s().document.logic!.nodes[set].settings).toEqual({ property: null })
    // A property every element has stays.
    s().setGraphNodeProperty(set, 'Rotation')
    s().setGraphNodeElement(set, label)
    expect(s().document.logic!.nodes[set].settings?.property).toBe('Rotation')
  })

  it('wires values and a Branch’s ways, one wire per input and way', () => {
    const { s, pressed, show, hide } = setup()
    const v = s().addVariable('boolean')
    const get1 = s().addGraphNode('GetVariable', { x: 0, y: 300 })
    const get2 = s().addGraphNode('GetVariable', { x: 0, y: 400 })
    s().updateGraphNodeSettings(get1, { variable: v })
    s().updateGraphNodeSettings(get2, { variable: v })
    const branch = s().addGraphNode('Branch', { x: 200, y: 300 })
    expect(s().connectGraphNodes(get1, branch, 'value', 'condition')).toBe(true)
    // A second value into the same input replaces the first.
    expect(s().connectGraphNodes(get2, branch, 'value', 'condition')).toBe(true)
    expect(s().connectGraphNodes(branch, show, 'true')).toBe(true)
    expect(s().connectGraphNodes(branch, hide, 'false')).toBe(true)
    expect(s().document.logic!.wires).toMatchObject([
      { from: get2, to: branch, fromPin: 'value', toPin: 'condition' },
      { from: branch, to: show, fromPin: 'true' },
      { from: branch, to: hide, fromPin: 'false' },
    ])
    // A plain flow wire still leaves its pins out, as files always had.
    s().connectGraphNodes(pressed, show)
    expect(s().document.logic!.wires.at(-1)).toEqual({
      id: expect.any(String),
      from: pressed,
      to: show,
    })
  })

  it('makes, changes and deletes variables', () => {
    const { s } = setup()
    const a = s().addVariable()
    const b = s().addVariable('boolean')
    const vars = () => s().document.logic!.variables!
    expect(vars()[a]).toMatchObject({
      name: 'Variable1',
      type: 'number',
      initial: 0,
    })
    expect(vars()[b]).toMatchObject({ name: 'Variable2', initial: false })

    // Changing the type resets the starting value, and drops wires that
    // no longer fit (a number into a true/false input).
    const get = s().addGraphNode('GetVariable', { x: 0, y: 300 })
    const compare = s().addGraphNode('Compare', { x: 200, y: 300 })
    s().updateGraphNodeSettings(get, { variable: a })
    s().connectGraphNodes(get, compare, 'value', 'a')
    s().updateVariable(a, { initial: 5 })
    s().updateVariable(a, { type: 'boolean' })
    expect(vars()[a].initial).toBe(false)
    expect(s().document.logic!.wires.some((w) => w.to === compare)).toBe(false)

    // Deleting one leaves its nodes asking for another.
    s().deleteVariable(a)
    expect(vars()[a]).toBeUndefined()
    expect(s().document.logic!.nodes[get].settings?.variable).toBeNull()
  })

  it('keeps a graph that only has variables', () => {
    const { s, pressed, show, hide } = setup()
    s().addVariable()
    s().deleteGraphItems([pressed, show, hide], [])
    expect(s().document.logic).toMatchObject({ nodes: {}, wires: [] })
  })

  it('makes, changes and deletes animations', () => {
    const { s } = setup()
    const id = s().addAnimation()
    expect(s().document.animations![id]).toEqual({
      id,
      name: 'Animation1',
      loop: false,
      tracks: [],
    })
    const play = s().addGraphNode('PlayAnimation', { x: 0, y: 300 })
    s().updateGraphNodeSettings(play, { animation: id })
    const steps = s().past.length
    s().updateAnimation(id, { loop: true })
    s().updateAnimation(id, { loop: true }) // no change, no step
    expect(s().past).toHaveLength(steps + 1)
    s().deleteAnimation(id)
    expect(s().document.animations).toBeUndefined()
    expect(s().document.logic!.nodes[play].settings?.animation).toBeNull()
  })

  it('sets keyframes at the playhead while the timeline captures', () => {
    const { s } = setup()
    const frame = s().addNode(s().document.rootId, 'Frame')
    const id = s().addAnimation()
    const position = (ys: number) => ({ xs: 0, xo: 0, ys, yo: 0 })
    s().updateAnimation(id, {
      tracks: [
        { id: 't', element: frame, property: 'Position', keyframes: [] },
      ],
    })
    s().setKeyframeCapture({ animation: id, time: 0.5 })
    const steps = s().past.length
    // Position has a track: it's keyed. Rotation hasn't: the design changes.
    s().updateProps(frame, { Position: position(0.3), Rotation: 10 })
    expect(s().past).toHaveLength(steps + 1)
    const [key] = s().document.animations![id].tracks[0].keyframes
    expect(key).toMatchObject({ time: 0.5, value: position(0.3) })
    expect(s().document.nodes[frame].props.Position).toBeUndefined()
    expect(s().document.nodes[frame].props.Rotation).toBe(10)
    // Not capturing: the design again.
    s().setKeyframeCapture(null)
    s().updateProps(frame, { Position: position(0.9) })
    expect(s().document.nodes[frame].props.Position).toEqual(position(0.9))
  })

  it('pastes a fragment with new ids, moved, as one undo step', () => {
    const { s, pressed, show, hide } = setup()
    s().connectGraphNodes(pressed, show)
    s().connectGraphNodes(show, hide)
    const fragment = copyGraphItems(s().document.logic!, [pressed, show])!
    const steps = s().past.length
    const ids = s().addGraphFragment(fragment, { x: 0, y: 100 })
    expect(s().past).toHaveLength(steps + 1)
    expect(ids).toHaveLength(2)
    expect(ids).not.toContain(pressed)
    const logic = s().document.logic!
    expect(logic.nodes[ids[0]]).toMatchObject({
      kind: 'Activated',
      at: { x: 0, y: 100 },
    })
    // The copy is wired to itself, not to the originals.
    expect(logic.wires.at(-1)).toMatchObject({ from: ids[0], to: ids[1] })
    expect(logic.wires).toHaveLength(3)
  })

  it('makes, changes, moves and deletes comment boxes', () => {
    const { s, pressed, show, hide } = setup()
    const id = s().addComment({ x: 10.4, y: 20 }, { width: 300, height: 200 })
    expect(s().document.logic!.comments![id]).toEqual({
      id,
      title: 'Comment',
      color: 'gray',
      at: { x: 10, y: 20 },
      size: { width: 300, height: 200 },
    })
    s().updateComment(id, { title: 'Shop', color: 'blue' })
    s().moveGraphNodes({ [id]: { x: 50, y: 60 } })
    expect(s().document.logic!.comments![id]).toMatchObject({
      title: 'Shop',
      color: 'blue',
      at: { x: 50, y: 60 },
    })
    // Deleting the box leaves what's in it; an emptied graph goes.
    s().deleteGraphItems([id], [])
    expect(s().document.logic!.comments).toBeUndefined()
    s().deleteGraphItems([pressed, show, hide], [])
    expect(s().document.logic).toBeUndefined()
  })
})

describe('readOnly', () => {
  it('ignores edits while on, and allows them again after', () => {
    const store = createDocumentStore()
    const rootId = store.getState().document.rootId
    store.getState().setReadOnly(true)
    store.getState().renameNode(rootId, 'Changed')
    expect(store.getState().document.nodes[rootId].name).not.toBe('Changed')
    expect(store.getState().past).toHaveLength(0)
    store.getState().setReadOnly(false)
    store.getState().renameNode(rootId, 'Changed')
    expect(store.getState().document.nodes[rootId].name).toBe('Changed')
  })
})

describe('undo while editing with someone else', () => {
  // A change a teammate made, as live editing applies it.
  function theirChange(
    store: ReturnType<typeof createDocumentStore>,
    changes: Change[],
  ) {
    const next = applyChecked(store.getState().document, changes)
    store.getState().applyRemote(next, changes)
  }

  it('undoes your edit and keeps theirs', () => {
    const store = createDocumentStore()
    const id = store.getState().addNode('root', 'Frame')
    store.getState().updateProps(id, { ZIndex: 5 }) // yours
    theirChange(store, [{ path: ['nodes', id, 'name'], value: 'Theirs' }])
    store.getState().undo()
    const node = store.getState().document.nodes[id]
    expect(node.props.ZIndex).toBeUndefined()
    expect(node.name).toBe('Theirs')
  })

  it('redoes your edit and still keeps theirs', () => {
    const store = createDocumentStore()
    const id = store.getState().addNode('root', 'Frame')
    store.getState().updateProps(id, { ZIndex: 5 })
    store.getState().undo()
    theirChange(store, [{ path: ['nodes', id, 'name'], value: 'Theirs' }])
    store.getState().redo()
    const node = store.getState().document.nodes[id]
    expect(node.props.ZIndex).toBe(5)
    expect(node.name).toBe('Theirs')
  })

  it("never undoes a teammate's edit", () => {
    const store = createDocumentStore()
    const id = store.getState().addNode('root', 'Frame')
    theirChange(store, [{ path: ['nodes', id, 'name'], value: 'Theirs' }])
    store.getState().undo() // undoes adding the frame, the only edit of yours
    expect(store.getState().document.nodes[id]).toBeUndefined()
    expect(store.getState().past).toHaveLength(0)
  })

  it('passes over an edit to an element they deleted', () => {
    const store = createDocumentStore()
    const kept = store.getState().addNode('root', 'Frame')
    const gone = store.getState().addNode('root', 'Frame')
    store.getState().updateProps(kept, { ZIndex: 1 })
    store.getState().updateProps(gone, { ZIndex: 2 })
    theirChange(store, [{ path: ['nodes', gone] }])
    theirChange(store, [{ path: ['nodes', kept, 'name'], value: 'Kept' }])
    // The newest step (an edit to the deleted element) has nothing left
    // to undo, so the edit before it is undone.
    store.getState().undo()
    expect(store.getState().document.nodes[kept].props.ZIndex).toBeUndefined()
    expect(store.getState().document.nodes[kept].name).toBe('Kept')
  })

  it('keeps their change out of the undo step of a drag under way', () => {
    const store = createDocumentStore()
    const id = store.getState().addNode('root', 'Frame')
    store.getState().beginGroup()
    store.getState().updateProps(id, { ZIndex: 1 })
    theirChange(store, [{ path: ['nodes', id, 'name'], value: 'Theirs' }])
    store.getState().updateProps(id, { ZIndex: 2 })
    store.getState().endGroup()
    store.getState().undo()
    const node = store.getState().document.nodes[id]
    expect(node.props.ZIndex).toBeUndefined()
    expect(node.name).toBe('Theirs')
  })
})
