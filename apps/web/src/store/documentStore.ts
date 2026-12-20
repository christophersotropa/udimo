import { current, isDraft, produce } from 'immer'
import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import { createId } from '../lib/ids.ts'
import { newAnimationName, withValueAt } from '../model/animations.ts'
import type { GraphFragment } from '../model/graphClipboard.ts'
import { applyChecked, type Change, diffDocuments } from '../model/changes.ts'
import { createEmptyDocument } from '../model/document.ts'
import {
  canConnect,
  canTarget,
  connectionOf,
  type GraphNodeId,
  type GraphComment,
  type GraphNodeKind,
  isFlowWire,
  type LogicGraph,
  type LogicVariable,
  type NodeSettings,
  settingsOf,
  usesProperty,
  type ValueType,
  valueOfType,
  type VariableId,
  type WireId,
  wireFits,
  zeroOf,
} from '../model/graph.ts'
import {
  isLogicProperty,
  type LogicPropertyName,
  type LogicValue,
  propertyFits,
  startingValue,
} from '../model/logicProperties.ts'
import { LAYOUT_MODIFIERS } from '../model/modifiers.ts'
import { isInside } from '../model/tree.ts'
import type {
  ClassName,
  ElementStates,
  ModifierClass,
  ModifierProps,
  NodeId,
  PreviewImage,
  Props,
  UiAnimation,
  UiDocument,
  UiNode,
} from '../model/types.ts'

// Any class except ScreenGui: the ScreenGui is always the root, and there is only one.
export type ElementClassName = Exclude<ClassName, 'ScreenGui'>

export type DocumentState = {
  document: UiDocument
  // Ids of the selected elements, in the order they were selected. This is
  // editor state, not part of the document: it's never exported or undone.
  selection: NodeId[]
  // While the animation timeline is open and paused: the animation it
  // shows and the playhead's time. A change (updateProps) to a property
  // that animation has a track for then sets a keyframe at that time
  // instead of changing the design, since that's what the canvas shows
  // there. Editor state, like the selection: never saved or undone.
  keyframeCapture: { animation: string; time: number } | null
  setKeyframeCapture: (capture: DocumentState['keyframeCapture']) => void
  // Undo history: your edits (newest last), and the ones you've undone,
  // ready for redo (newest last). Only your own edits are in it, never a
  // teammate's (see UndoStep).
  past: UndoStep[]
  future: UndoStep[]

  // Selects one element. With `additive` (Shift-click) it's added to the
  // selection instead, or removed if it was already selected.
  select: (id: NodeId, additive?: boolean) => void
  // Replaces the whole selection with `ids` (repeats dropped), e.g. the
  // elements under a selection box. Does nothing if that's already it.
  setSelection: (ids: NodeId[]) => void
  clearSelection: () => void

  undo: () => void
  redo: () => void
  // Everything between beginGroup() and endGroup() becomes one undo step,
  // e.g. all the small moves of one drag, or all the keystrokes in one box.
  beginGroup: () => void
  endGroup: () => void

  // Replaces the whole document, e.g. when opening a project file.
  // Also clears the undo history.
  loadDocument: (document: UiDocument) => void
  // Live editing (store/liveEdits.ts): swaps in the document after a change
  // someone else made. Not an undo step (undo is for your own edits), and
  // it works while view only is on. `remoteDocument` is that document for
  // as long as it's the current one, so code that reacts to edits (cloud
  // saving) can tell theirs from yours; any edit of your own clears it.
  // `changes` are what they changed: a drag of yours that's under way
  // (see beginGroup) then still undoes as only your part.
  applyRemote: (document: UiDocument, changes?: Change[]) => void
  remoteDocument: UiDocument | null
  // View only (a shared link): every edit is ignored until it's turned off.
  // Selecting, copying and exporting still work.
  readOnly: boolean
  setReadOnly: (readOnly: boolean) => void
  // Adds a new element as the last child of `parentId` and returns its id.
  addNode: (
    parentId: NodeId,
    className: ElementClassName,
    props?: Props,
  ) => NodeId
  renameNode: (id: NodeId, name: string) => void
  // Sets an element's hover and press looks (see model/states.ts), or
  // removes them (undefined).
  setStates: (id: NodeId, states: ElementStates | undefined) => void
  // Locks or unlocks an element on the canvas (see UiNode.locked).
  setLocked: (id: NodeId, locked: boolean) => void
  // Turns its parent's UIPageLayout to this page on the canvas (see
  // UiNode.shownPage). Not an undo step: like scrolling, it changes the
  // view, not the design. Does nothing if `id` isn't a page.
  showPage: (id: NodeId) => void
  // Shows a picture from your computer on an image element (see
  // UiNode.previewImage), or none (null). `image` is stored under `key`
  // unless a picture is already there (the same file, used again).
  setPreviewImage: (
    id: NodeId,
    preview: { key: string; image: PreviewImage } | null,
  ) => void
  // Merges `props` into the node's props. A value of `undefined` removes
  // that property, so it goes back to Roblox's default.
  updateProps: (id: NodeId, props: Props) => void
  // Turns a modifier on (with its defaults) or off. Does nothing if it's
  // already in that state.
  addModifier: (id: NodeId, modifier: ModifierClass) => void
  removeModifier: (id: NodeId, modifier: ModifierClass) => void
  // Merges props into a modifier the element has, like updateProps.
  updateModifier: <K extends ModifierClass>(
    id: NodeId,
    modifier: K,
    props: ModifierProps[K],
  ) => void
  // Moves a node under `newParentId` at position `index` (default: last).
  moveNode: (id: NodeId, newParentId: NodeId, index?: number) => void
  // Deletes a node and everything inside it.
  deleteNode: (id: NodeId) => void

  // The logic graph (model/graph.ts). Each is one undo step, like the
  // element edits above.
  // Adds a graph node at a point on the graph's canvas and returns its id.
  addGraphNode: (
    kind: GraphNodeKind,
    at: { x: number; y: number },
    element?: NodeId | null,
  ) => GraphNodeId
  // Moves graph nodes (a drag: group it with beginGroup/endGroup).
  moveGraphNodes: (moves: Record<GraphNodeId, { x: number; y: number }>) => void
  // Wires pin `fromPin` of `from` to pin `toPin` of `to` (a flow wire's
  // "next" and "in" if left out), replacing a wire already on that flow
  // way out, or already bringing a value into that input. Returns false
  // (and changes nothing) if canConnect says no.
  connectGraphNodes: (
    from: GraphNodeId,
    to: GraphNodeId,
    fromPin?: string,
    toPin?: string,
  ) => boolean
  // Deletes graph nodes (with every wire touching them), comment boxes
  // (by id, in the same list) and wires.
  deleteGraphItems: (nodeIds: GraphNodeId[], wireIds: WireId[]) => void
  // Pastes a copied fragment (see model/graphClipboard.ts), moved by
  // `offset`, as one undo step. Everything gets a new id; returns the new
  // ids (graph nodes and comment boxes).
  addGraphFragment: (
    fragment: GraphFragment,
    offset: { x: number; y: number },
  ) => string[]
  // A comment box at a place and size (see GraphComment); returns its id.
  addComment: (
    at: { x: number; y: number },
    size: { width: number; height: number },
  ) => string
  // Renames, recolours, moves or resizes a comment box.
  updateComment: (
    id: string,
    changes: Partial<Omit<GraphComment, 'id'>>,
  ) => void
  // Points a graph node at an element (its element reference). Returns
  // false (and changes nothing) if the node can't use that element (see
  // canTarget in model/graph.ts).
  setGraphNodeElement: (id: GraphNodeId, element: NodeId) => boolean
  // Changes some of a graph node's settings (see NodeSettings), merged
  // into the ones it has. No undo step if nothing changes.
  updateGraphNodeSettings: (id: GraphNodeId, settings: NodeSettings) => void
  // Picks the property a SetProperty or Tween node changes. Its value
  // starts as the element's current one (see startingValue).
  setGraphNodeProperty: (id: GraphNodeId, property: LogicPropertyName) => void
  // The graph's variables (see LogicVariable). Adding one returns its id.
  addVariable: (type?: ValueType) => VariableId
  // Renames it, or changes its type (its starting value then resets) or
  // starting value.
  updateVariable: (
    id: VariableId,
    changes: Partial<Omit<LogicVariable, 'id'>>,
  ) => void
  // Deletes it: graph nodes that used it ask for another.
  deleteVariable: (id: VariableId) => void
  // The keyframe animations (see model/animations.ts). Adding one returns
  // its id; changing one merges in what's given (its whole track list, if
  // given); deleting one leaves the Play animation nodes that played it
  // asking for another.
  addAnimation: () => string
  updateAnimation: (
    id: string,
    changes: Partial<Omit<UiAnimation, 'id'>>,
  ) => void
  deleteAnimation: (id: string) => void
}

// One edit of yours: the document just before it and just after it.
//
// Working alone, undo simply puts `before` back. But if a teammate has
// changed the design since (live editing), putting an old version back
// would throw their work away too. So then undo works out what your edit
// changed (model/changes.ts) and reverses only that, on top of the
// document as it is now.
export type UndoStep = { before: UiDocument; after: UiDocument }

// Takes a step from `from` to `to`, starting at the document `now`.
// Returns the document to show, or null if nothing of the step is left to
// do (a teammate deleted the element it was about, say).
function travel(now: UiDocument, from: UiDocument, to: UiDocument) {
  if (now === from) return to // nothing happened in between: the usual case
  try {
    const next = applyChecked(now, diffDocuments(from, to))
    return next === now ? null : next
  } catch {
    return null // the result wouldn't be a sound document: skip the step
  }
}

// How many undo steps to keep. Old versions share every unchanged node with
// newer ones (Immer's structural sharing), so each step costs little memory.
const HISTORY_LIMIT = 200

// ---------- Helpers ----------
// Every action checks its input and throws on a mistake. Inside Immer, a throw
// cancels the whole change, so the document is never left half-edited.

function getNode(doc: UiDocument, id: NodeId): UiNode {
  const node = doc.nodes[id]
  if (!node) throw new Error(`No node with id "${id}"`)
  return node
}

function assertNotRoot(doc: UiDocument, id: NodeId, action: string) {
  if (id === doc.rootId) throw new Error(`Cannot ${action} the root ScreenGui`)
}

function removeFromParent(doc: UiDocument, node: UiNode) {
  if (node.parentId === null) return
  const parent = getNode(doc, node.parentId)
  parent.children = parent.children.filter((childId) => childId !== node.id)
}

// Drops selected ids that no longer exist (after a delete, undo or redo).
function keepExistingSelection(state: DocumentState) {
  state.selection = state.selection.filter((id) => state.document.nodes[id])
}

// True if a graph has nothing in it worth keeping in the file.
const isEmptyGraph = (logic: LogicGraph) =>
  Object.keys(logic.nodes).length === 0 &&
  Object.keys(logic.variables ?? {}).length === 0 &&
  Object.keys(logic.comments ?? {}).length === 0

// Drops wires that no longer fit their pins (after a variable changed
// type, say, a value wire may carry the wrong one). Only touches the list
// if one goes, so an edit that changes nothing saves no undo step.
function pruneWires(logic: LogicGraph) {
  const kept = logic.wires.filter((w) => wireFits(logic, connectionOf(w)))
  if (kept.length !== logic.wires.length) logic.wires = kept
}

// Saves an edit as an undo step. A new edit makes the redo list meaningless.
function pushHistory(
  state: DocumentState,
  before: UiDocument,
  after: UiDocument,
) {
  state.past.push({ before, after })
  if (state.past.length > HISTORY_LIMIT) state.past.shift()
  state.future = []
}

// ---------- The store ----------

// A function that builds a fresh store, so each test can start from a clean one.
export function createDocumentStore(
  initialDocument: UiDocument = createEmptyDocument(),
) {
  // The document when the current group began, or null when not grouping.
  // It lives outside the store state because nothing on screen shows it.
  let groupStart: UiDocument | null = null

  return create<DocumentState>()(
    immer((set, get) => {
      // Every document edit goes through here. Immer's produce() makes the
      // new version; if nothing actually changed it hands back the same
      // object, and we skip saving an undo step that would do nothing.
      function change(recipe: (doc: UiDocument) => void) {
        if (get().readOnly) return // view only: see setReadOnly
        const before = get().document
        const after = produce(before, recipe)
        if (after === before) return

        set((state) => {
          state.document = after
          state.remoteDocument = null
          if (groupStart === null) pushHistory(state, before, after)
          keepExistingSelection(state)
        })
      }

      return {
        document: initialDocument,
        remoteDocument: null,
        selection: [],
        keyframeCapture: null,
        setKeyframeCapture: (keyframeCapture) => set({ keyframeCapture }),
        readOnly: false,
        setReadOnly: (readOnly) => set({ readOnly }),
        past: [],
        future: [],

        select: (id, additive = false) => {
          set((state) => {
            getNode(state.document, id) // throws if the id doesn't exist
            assertNotRoot(state.document, id, 'select')
            if (!additive) {
              state.selection = [id]
            } else if (state.selection.includes(id)) {
              state.selection = state.selection.filter((other) => other !== id)
            } else {
              state.selection.push(id)
            }
          })
        },

        setSelection: (ids) => {
          const unique = [...new Set(ids)]
          const { document, selection } = get()
          for (const id of unique) {
            getNode(document, id) // throws if the id doesn't exist
            assertNotRoot(document, id, 'select')
          }
          // Skip the update when nothing changed, so a selection box that
          // moves without touching anything new doesn't redraw the editor.
          const same =
            unique.length === selection.length &&
            unique.every((id, i) => id === selection[i])
          if (same) return
          set((state) => {
            state.selection = unique
          })
        },

        clearSelection: () => {
          set((state) => {
            state.selection = []
          })
        },

        undo: () => {
          get().endGroup() // finish anything half-grouped first
          const now = get().document
          const past = [...get().past]
          // Steps with nothing left to undo are passed over.
          let next: UiDocument | null = null
          while (next === null && past.length > 0) {
            const step = past.pop()!
            next = travel(now, step.after, step.before)
          }
          const to = next
          set((state) => {
            state.past = past
            if (!to) return
            // Redo goes from this document back to where it was.
            state.future.push({ before: to, after: now })
            state.document = to
            state.remoteDocument = null
            keepExistingSelection(state)
          })
        },

        redo: () => {
          get().endGroup()
          const now = get().document
          const future = [...get().future]
          let next: UiDocument | null = null
          while (next === null && future.length > 0) {
            const step = future.pop()!
            next = travel(now, step.before, step.after)
          }
          const to = next
          set((state) => {
            state.future = future
            if (!to) return
            state.past.push({ before: now, after: to })
            state.document = to
            state.remoteDocument = null
            keepExistingSelection(state)
          })
        },

        beginGroup: () => {
          if (groupStart === null) groupStart = get().document
        },

        endGroup: () => {
          const start = groupStart
          if (start === null) return
          groupStart = null
          // Only save a step if the group actually changed something.
          const end = get().document
          if (end !== start) set((state) => pushHistory(state, start, end))
        },

        loadDocument: (document) => {
          groupStart = null
          set((state) => {
            state.document = document
            state.remoteDocument = null
            state.selection = [] // old ids mean nothing in the new document
            state.past = []
            state.future = []
          })
        },

        applyRemote: (document, changes) => {
          if (document === get().document) return
          if (groupStart !== null && changes) {
            // Their change goes into the start of your group too, so the
            // group's undo step holds your edits only.
            try {
              groupStart = applyChecked(groupStart, changes)
            } catch {
              // Doesn't fit the older document: leave the start as it is.
            }
          }
          set((state) => {
            state.document = document
            state.remoteDocument = document
            keepExistingSelection(state) // they may have deleted it
          })
        },

        addNode: (parentId, className, props = {}) => {
          const id = createId()
          change((doc) => {
            const parent = getNode(doc, parentId)
            doc.nodes[id] = {
              id,
              className,
              name: className, // Roblox also names new instances after their class
              parentId,
              children: [],
              props: { ...props },
            }
            parent.children.push(id)
          })
          return id
        },

        renameNode: (id, name) => {
          change((doc) => {
            getNode(doc, id).name = name
          })
        },

        setPreviewImage: (id, preview) => {
          change((doc) => {
            const node = getNode(doc, id)
            if (!preview) {
              delete node.previewImage
              return
            }
            doc.images ??= {}
            doc.images[preview.key] ??= preview.image
            node.previewImage = preview.key
          })
        },

        setStates: (id, states) => {
          change((doc) => {
            const node = getNode(doc, id)
            if (states) node.states = structuredClone(states)
            else delete node.states
          })
        },

        setLocked: (id, locked) => {
          change((doc) => {
            const node = getNode(doc, id)
            // Unlocked is the normal state, so unlocking removes the field
            // instead of storing `false`.
            if (locked) node.locked = true
            else delete node.locked
          })
        },

        showPage: (id) => {
          const node = get().document.nodes[id]
          const parentId = node?.parentId
          if (!parentId) return
          const parent = get().document.nodes[parentId]
          if (!parent.modifiers?.UIPageLayout || parent.shownPage === id) return
          // Straight onto the document, skipping change(), so no undo step
          // is saved. (Undo goes back to a version with whatever page was
          // shown then, which is harmless.)
          set((state) => {
            state.document.nodes[parentId].shownPage = id
          })
        },

        updateProps: (id, props) => {
          const capture = get().keyframeCapture
          change((doc) => {
            const node = getNode(doc, id)
            for (const key of Object.keys(props) as (keyof Props)[]) {
              const value = props[key]
              // Capturing, and the animation has a track for it: the value
              // goes into a keyframe at the playhead instead. (Read afresh
              // each time: a resize keys Size and Position in one go.)
              const animation = capture && doc.animations?.[capture.animation]
              if (animation && value !== undefined && isLogicProperty(key)) {
                // A snapshot of the draft (or, after an earlier key in this
                // same change, the plain object put there).
                const keyed = withValueAt(
                  isDraft(animation) ? current(animation) : animation,
                  id,
                  key,
                  capture.time,
                  structuredClone(value) as LogicValue,
                  createId(),
                )
                if (keyed) {
                  doc.animations![capture.animation] = keyed
                  continue
                }
              }
              if (value === undefined) {
                delete node.props[key]
              } else {
                // Copying key by key (instead of replacing the whole props
                // object) lets Immer spot when nothing really changed.
                Object.assign(node.props, { [key]: value })
              }
            }
          })
        },

        addModifier: (id, modifier) => {
          change((doc) => {
            assertNotRoot(doc, id, 'add a modifier to')
            const node = getNode(doc, id)
            node.modifiers ??= {} // ??= : set it only if it's missing
            if (node.modifiers[modifier]) return // already on
            // Only one layout per element: a new one replaces the old.
            if (LAYOUT_MODIFIERS.includes(modifier)) {
              for (const layout of LAYOUT_MODIFIERS)
                delete node.modifiers[layout]
            }
            node.modifiers[modifier] = {}
          })
        },

        removeModifier: (id, modifier) => {
          change((doc) => {
            const node = getNode(doc, id)
            if (!node.modifiers?.[modifier]) return
            delete node.modifiers[modifier]
            // No modifiers left: drop the field, so the document stays tidy.
            if (Object.keys(node.modifiers).length === 0) delete node.modifiers
          })
        },

        updateModifier: (id, modifier, props) => {
          change((doc) => {
            const current = getNode(doc, id).modifiers?.[modifier] as
              Record<string, unknown> | undefined
            if (!current) throw new Error(`Node "${id}" has no ${modifier}`)
            for (const [key, value] of Object.entries(props)) {
              if (value === undefined) delete current[key]
              else Object.assign(current, { [key]: value })
            }
          })
        },

        moveNode: (id, newParentId, index) => {
          change((doc) => {
            assertNotRoot(doc, id, 'move')
            const node = getNode(doc, id)
            const newParent = getNode(doc, newParentId)
            if (isInside(doc, newParentId, id)) {
              throw new Error(
                'Cannot move a node into itself or its own children',
              )
            }

            removeFromParent(doc, node)
            const at = index ?? newParent.children.length
            newParent.children.splice(at, 0, id)
            node.parentId = newParentId
          })
        },

        deleteNode: (id) => {
          change((doc) => {
            assertNotRoot(doc, id, 'delete')
            const node = getNode(doc, id)
            removeFromParent(doc, node)

            // Delete the node, then its children, their children, and so on.
            const toDelete = [id]
            while (toDelete.length > 0) {
              const current = getNode(doc, toDelete.pop()!)
              toDelete.push(...current.children)
              delete doc.nodes[current.id]
            }
          })
        },

        addGraphNode: (kind, at, element = null) => {
          const id = createId()
          change((doc) => {
            doc.logic ??= { nodes: {}, wires: [] }
            doc.logic.nodes[id] = { id, kind, at: { ...at }, element }
          })
          return id
        },

        moveGraphNodes: (moves) => {
          change((doc) => {
            for (const [id, at] of Object.entries(moves)) {
              // A graph node or a comment box: both have a place.
              const item = doc.logic?.nodes[id] ?? doc.logic?.comments?.[id]
              // Only write real moves, so a drag that ends where it began
              // saves no undo step.
              if (item && (item.at.x !== at.x || item.at.y !== at.y)) {
                item.at = { x: at.x, y: at.y }
              }
            }
          })
        },

        connectGraphNodes: (from, to, fromPin = 'next', toPin = 'in') => {
          const graph = get().document.logic
          const wanted = { from, fromPin, to, toPin }
          if (!graph || !canConnect(graph, wanted)) return false
          const flow = toPin === 'in'
          change((doc) => {
            const logic = doc.logic!
            const same = (w: (typeof logic.wires)[number]) => {
              const c = connectionOf(w)
              return (
                c.from === from &&
                c.fromPin === fromPin &&
                c.to === to &&
                c.toPin === toPin
              )
            }
            // Already wired just so: nothing to do.
            if (logic.wires.some(same)) return
            // The wire it replaces: the one on that way out (flow), or
            // into that input (value).
            logic.wires = logic.wires.filter((w) => {
              const c = connectionOf(w)
              return flow
                ? !(isFlowWire(w) && c.from === from && c.fromPin === fromPin)
                : !(!isFlowWire(w) && c.to === to && c.toPin === toPin)
            })
            // The usual flow pins are left out, as files have always had.
            logic.wires.push({
              id: createId(),
              from,
              to,
              ...(fromPin !== 'next' && { fromPin }),
              ...(toPin !== 'in' && { toPin }),
            })
          })
          return true
        },

        deleteGraphItems: (nodeIds, wireIds) => {
          change((doc) => {
            const logic = doc.logic
            if (!logic) return
            const nodes = new Set(nodeIds.filter((id) => logic.nodes[id]))
            const wires = new Set(wireIds)
            const kept = logic.wires.filter(
              (w) => !wires.has(w.id) && !nodes.has(w.from) && !nodes.has(w.to),
            )
            // Only replace the list if a wire went (a new list counts as a
            // change, and would save an undo step that does nothing).
            if (kept.length !== logic.wires.length) logic.wires = kept
            for (const id of nodes) delete logic.nodes[id]
            // Comment boxes are deleted by id too (not what's inside them).
            for (const id of nodeIds) {
              if (logic.comments?.[id]) delete logic.comments[id]
            }
            if (logic.comments && Object.keys(logic.comments).length === 0) {
              delete logic.comments
            }
            // An empty graph goes away, so the file doesn't keep an empty
            // one (unless it still has variables or comments).
            if (isEmptyGraph(logic)) delete doc.logic
          })
        },

        addGraphFragment: (fragment, offset) => {
          const ids = new Map<string, string>()
          for (const item of [...fragment.nodes, ...fragment.comments]) {
            ids.set(item.id, createId())
          }
          const moved = (at: { x: number; y: number }) => ({
            x: Math.round(at.x + offset.x),
            y: Math.round(at.y + offset.y),
          })
          change((doc) => {
            const logic = (doc.logic ??= { nodes: {}, wires: [] })
            for (const node of fragment.nodes) {
              const id = ids.get(node.id)!
              logic.nodes[id] = {
                ...structuredClone(node),
                id,
                at: moved(node.at),
              }
            }
            for (const wire of fragment.wires) {
              logic.wires.push({
                ...wire,
                id: createId(),
                from: ids.get(wire.from)!,
                to: ids.get(wire.to)!,
              })
            }
            for (const comment of fragment.comments) {
              const id = ids.get(comment.id)!
              logic.comments ??= {}
              logic.comments[id] = {
                ...structuredClone(comment),
                id,
                at: moved(comment.at),
              }
            }
            // A pasted node may use a variable this graph doesn't have (or
            // no longer has): its wires are checked like any others.
            pruneWires(logic)
          })
          return [...ids.values()]
        },

        addComment: (at, size) => {
          const id = createId()
          change((doc) => {
            const logic = (doc.logic ??= { nodes: {}, wires: [] })
            logic.comments ??= {}
            logic.comments[id] = {
              id,
              title: 'Comment',
              color: 'gray',
              at: { x: Math.round(at.x), y: Math.round(at.y) },
              size: {
                width: Math.round(size.width),
                height: Math.round(size.height),
              },
            }
          })
          return id
        },

        updateComment: (id, changes) => {
          const comment = get().document.logic?.comments?.[id]
          if (!comment) return
          const next = { ...comment, ...structuredClone(changes), id }
          if (JSON.stringify(next) === JSON.stringify(comment)) return
          change((doc) => {
            doc.logic!.comments![id] = next
          })
        },

        setGraphNodeElement: (id, element) => {
          const { document } = get()
          const node = document.logic?.nodes[id]
          if (!node || !canTarget(document, node, element)) return false
          // Already that element: no undo step.
          if (node.element === element) return true
          change((doc) => {
            const target = doc.logic!.nodes[id]
            target.element = element
            // A property the new element doesn't have (TextColor3 on a
            // Frame) is cleared, so the node asks for another.
            const { property } = settingsOf(target)
            if (
              usesProperty(target.kind) &&
              property !== null &&
              !propertyFits(doc.nodes[element].className, property)
            ) {
              target.settings = { ...target.settings, property: null }
              delete target.settings.value
              // A Get property without one has no output, so its wires go.
              pruneWires(doc.logic!)
            }
          })
          return true
        },

        updateGraphNodeSettings: (id, settings) => {
          const node = get().document.logic?.nodes[id]
          if (!node) return
          const before = node.settings ?? {}
          const changed = (
            Object.keys(settings) as (keyof NodeSettings)[]
          ).some(
            (key) =>
              JSON.stringify(before[key]) !== JSON.stringify(settings[key]),
          )
          if (!changed) return
          change((doc) => {
            const target = doc.logic!.nodes[id]
            target.settings = { ...target.settings, ...settings }
            // A new variable or mode can change what a pin takes.
            pruneWires(doc.logic!)
          })
        },

        addVariable: (type = 'number') => {
          const id = createId()
          change((doc) => {
            doc.logic ??= { nodes: {}, wires: [] }
            const variables = (doc.logic.variables ??= {})
            // "Variable1", "Variable2"... the first not taken.
            const names = new Set(Object.values(variables).map((v) => v.name))
            let n = 1
            while (names.has(`Variable${n}`)) n++
            variables[id] = {
              id,
              name: `Variable${n}`,
              type,
              initial: zeroOf(type),
            }
          })
          return id
        },

        updateVariable: (id, changes) => {
          const variable = get().document.logic?.variables?.[id]
          if (!variable) return
          const next = { ...variable, ...changes }
          // A new type starts from that type's zero.
          if (changes.type && changes.type !== variable.type) {
            next.initial = zeroOf(changes.type)
          }
          next.initial = valueOfType(next.type, next.initial)
          if (JSON.stringify(next) === JSON.stringify(variable)) return
          change((doc) => {
            doc.logic!.variables![id] = next
            pruneWires(doc.logic!)
          })
        },

        addAnimation: () => {
          const id = createId()
          change((doc) => {
            doc.animations ??= {}
            doc.animations[id] = {
              id,
              name: newAnimationName(doc),
              loop: false,
              tracks: [],
            }
          })
          return id
        },

        updateAnimation: (id, changes) => {
          const animation = get().document.animations?.[id]
          if (!animation) return
          const next = { ...animation, ...structuredClone(changes), id }
          if (JSON.stringify(next) === JSON.stringify(animation)) return
          change((doc) => {
            doc.animations![id] = next
          })
        },

        deleteAnimation: (id) => {
          if (!get().document.animations?.[id]) return
          change((doc) => {
            delete doc.animations![id]
            if (Object.keys(doc.animations!).length === 0) delete doc.animations
            for (const node of Object.values(doc.logic?.nodes ?? {})) {
              if (node.settings?.animation === id)
                node.settings.animation = null
            }
          })
        },

        deleteVariable: (id) => {
          if (!get().document.logic?.variables?.[id]) return
          change((doc) => {
            const logic = doc.logic!
            delete logic.variables![id]
            for (const node of Object.values(logic.nodes)) {
              if (node.settings?.variable === id) node.settings.variable = null
            }
            pruneWires(logic)
            if (Object.keys(logic.variables!).length === 0) {
              delete logic.variables
            }
            if (isEmptyGraph(logic)) {
              delete doc.logic
            }
          })
        },

        setGraphNodeProperty: (id, property) => {
          const { document, updateGraphNodeSettings } = get()
          const node = document.logic?.nodes[id]
          if (!node || !usesProperty(node.kind)) return
          if (settingsOf(node).property === property) return
          const element = node.element ? document.nodes[node.element] : null
          updateGraphNodeSettings(id, {
            property,
            value: startingValue(property, element ?? null),
          })
        },
      }
    }),
  )
}

// The type of a store built by createDocumentStore, for functions that take one.
export type DocumentStore = ReturnType<typeof createDocumentStore>

// The one store the editor uses. In React: useDocumentStore((s) => s.document)
export const useDocumentStore = createDocumentStore()
