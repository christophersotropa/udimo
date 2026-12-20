import { checkDocument } from './project.ts'
import { isInside } from './tree.ts'
import type { NodeId, UiDocument, UiNode } from './types.ts'

// Changes: an edit, written as small messages that another browser can
// apply to its own copy of the document (live editing, store/liveEdits.ts).
// Plain TypeScript, no React.
//
// A change is an address in the document (its `path`) and the new value to
// put there; without a value, whatever is at the address is removed:
//
//   { path: ['nodes', 'abc', 'props', 'Size'], value: { xs: 0, ... } }
//   { path: ['nodes', 'abc', 'name'], value: 'Title' }
//   { path: ['nodes', 'abc'] }                      (the element is deleted)
//
// diffDocuments compares the document before and after an edit and lists
// the changes between them. applyChanges does the opposite. Because each
// property has its own address, two people changing different properties of
// one element both keep their change.

export type Change = { path: string[]; value?: unknown }

type JsonRecord = Record<string, unknown>
function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// ---------- Comparing ----------

/**
 * Whether the object at `path` is compared key by key (true) or treated as
 * one value that's replaced whole (false). An element's properties are
 * split, so each has its own address; a value like a Size or a colour is
 * not, so nobody ends up with half of one.
 */
function splits(path: string[]): boolean {
  const [top, , field, part] = path
  switch (path.length) {
    case 0: // the document: nodes, images, logic, animations
    case 1: // each of those: one entry per id
      return true
    case 2: // one element, one animation, or the graph's nodes / variables
      return top === 'nodes' || top === 'animations' || top === 'logic'
    case 3: // an element's props, modifiers and states; one graph node
      return top === 'logic' || (top === 'nodes' && isSplitField(field))
    case 4: // one modifier's properties; the hover or pressed look
      return (
        top === 'nodes' &&
        (field === 'modifiers' || (field === 'states' && part !== 'seconds'))
      )
    default:
      return false
  }
}
const isSplitField = (field: string) =>
  field === 'props' || field === 'modifiers' || field === 'states'

/** Parts of the document that are never sent. */
function isLocalOnly(path: string[], key: string): boolean {
  // The root never changes.
  if (path.length === 0) return key === 'rootId'
  // Which page of a page layout the canvas shows is each person's own view.
  return path.length === 2 && path[0] === 'nodes' && key === 'shownPage'
}

/** True when two values from a document hold the same data. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameValue(item, b[i]))
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a)
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]))
    )
  }
  return false
}

/**
 * The changes that turn `before` into `after`, in an order that's safe to
 * apply: new elements first (a parent before its children), then
 * everything else, then deleted elements.
 */
export function diffDocuments(before: UiDocument, after: UiDocument): Change[] {
  if (before === after) return []
  const added = new Set<NodeId>()
  const sets: Change[] = []
  const removes: Change[] = []

  function walk(a: unknown, b: unknown, path: string[]) {
    // Unchanged parts of a document are the very same object in both
    // versions (the store never edits one in place), so most of the
    // document is skipped right here.
    if (a === b) return
    if (isRecord(a) && isRecord(b) && splits(path)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (!isLocalOnly(path, key)) walk(a[key], b[key], [...path, key])
      }
      return
    }
    if (sameValue(a, b)) return
    const isElement = path.length === 2 && path[0] === 'nodes'
    if (isElement && b !== undefined) added.add(path[1])
    else if (isElement) {
      // Deleting an element deletes everything inside it, so only the top
      // of a deleted branch is listed.
      const parent = before.nodes[path[1]]?.parentId
      if (parent && after.nodes[parent]) removes.push({ path })
    } else if (b === undefined) sets.push({ path })
    else sets.push({ path, value: b })
  }
  walk(before, after, [])

  // New elements, walking the tree from the top so a parent comes before
  // its children and brothers and sisters come in their order.
  const adds: Change[] = []
  const orders: Change[] = []
  if (added.size > 0) {
    const queue = [after.rootId]
    while (queue.length > 0) {
      const node = after.nodes[queue.shift()!]
      if (!node) continue
      if (added.has(node.id)) {
        const { shownPage: _mine, ...shared } = node
        adds.push({ path: ['nodes', node.id], value: shared })
        // Its children join it one by one (new ones, or existing ones
        // moved into it), so their order is sent too.
        if (node.children.length > 1) {
          orders.push({
            path: ['nodes', node.id, 'children'],
            value: node.children,
          })
        }
      }
      queue.push(...node.children)
    }
  }
  // An element's new parent is applied before any list of children that
  // names it.
  const isMove = (change: Change) =>
    change.path[0] === 'nodes' && change.path[2] === 'parentId'
  sets.sort((x, y) => Number(isMove(y)) - Number(isMove(x)))
  return [...adds, ...sets, ...orders, ...removes]
}

// ---------- Applying ----------

/**
 * `doc` with the changes applied, as a new document (`doc` itself is not
 * touched; unchanged parts are shared). Returns `doc` when nothing changes.
 *
 * A change that no longer fits is skipped, not an error: someone else may
 * have deleted the element it's about a moment ago, and deleting beats
 * editing. The tree is kept whole whatever arrives: an element is always
 * listed by exactly the parent it names.
 *
 * The result is not checked here: see applyChecked.
 */
export function applyChanges(doc: UiDocument, changes: Change[]): UiDocument {
  let next = doc
  for (const { path, value } of changes) {
    const [top, id, field] = path
    if (top === 'nodes' && path.length === 2) {
      next =
        value === undefined ? removeNode(next, id) : putNode(next, id, value)
    } else if (top === 'nodes' && path.length === 3 && field === 'parentId') {
      next = moveNode(next, id, value)
    } else if (top === 'nodes' && path.length === 3 && field === 'children') {
      next = orderChildren(next, id, value)
    } else if (top === 'nodes' && path.length === 3 && field === 'id') {
      // An element's id never changes.
    } else if (top !== 'rootId' && !(top === 'nodes' && path.length === 1)) {
      next = withAt(next, path, value) as UiDocument
    }
  }
  return next
}

// `target` with `value` put at `path` (or what's there removed, when
// `value` is undefined). Only the objects along the path are copied. If
// the path leads nowhere, `target` comes back as it was.
function withAt(target: unknown, path: string[], value: unknown): unknown {
  if (!isRecord(target)) return target
  const [key, ...rest] = path
  if (rest.length === 0) {
    if (value !== undefined) return { ...target, [key]: value }
    if (!Object.hasOwn(target, key)) return target
    const { [key]: _removed, ...others } = target
    return others
  }
  if (!Object.hasOwn(target, key)) return target
  const child = withAt(target[key], rest, value)
  return child === target[key] ? target : { ...target, [key]: child }
}

const nodeOf = (doc: UiDocument, id: unknown): UiNode | undefined =>
  typeof id === 'string' && Object.hasOwn(doc.nodes, id)
    ? doc.nodes[id]
    : undefined

const without = (list: NodeId[], id: NodeId) =>
  list.filter((other) => other !== id)

// Adds a new element under the parent it names (or replaces one that's
// already there). Skipped if that parent is gone.
function putNode(doc: UiDocument, id: NodeId, value: unknown): UiDocument {
  if (!isRecord(value) || id === doc.rootId) return doc
  const parent = nodeOf(doc, value.parentId)
  if (!parent || parent.id === id) return doc
  const nodes = { ...doc.nodes }
  const old = nodeOf(doc, id)
  if (old) {
    // Already here: keep what's inside it, and leave its old parent.
    if (isInside(doc, parent.id, id)) return doc
    const oldParent = nodeOf(doc, old.parentId)
    if (oldParent && oldParent.id !== parent.id) {
      nodes[oldParent.id] = {
        ...oldParent,
        children: without(oldParent.children, id),
      }
    }
  }
  // Its children arrive as changes of their own, right after it, and each
  // adds itself to this list.
  nodes[id] = { ...value, id, children: old ? old.children : [] } as UiNode
  const into = nodes[parent.id]
  if (!into.children.includes(id)) {
    nodes[parent.id] = { ...into, children: [...into.children, id] }
  }
  return { ...doc, nodes }
}

// Deletes an element and everything inside it.
function removeNode(doc: UiDocument, id: NodeId): UiDocument {
  const node = nodeOf(doc, id)
  if (!node || id === doc.rootId) return doc
  const nodes = { ...doc.nodes }
  const parent = nodeOf(doc, node.parentId)
  if (parent) {
    nodes[parent.id] = { ...parent, children: without(parent.children, id) }
  }
  const toDelete = [id]
  while (toDelete.length > 0) {
    const current = toDelete.pop()!
    if (!Object.hasOwn(nodes, current)) continue
    toDelete.push(...nodes[current].children)
    delete nodes[current]
  }
  return { ...doc, nodes }
}

// Moves an element under another parent, at the end (the parent's list of
// children, which follows, puts it in place). Skipped if it would put an
// element inside itself.
function moveNode(doc: UiDocument, id: NodeId, parentId: unknown): UiDocument {
  const node = nodeOf(doc, id)
  const parent = nodeOf(doc, parentId)
  if (!node || !parent || id === doc.rootId) return doc
  if (node.parentId === parent.id || isInside(doc, parent.id, id)) return doc
  const nodes = { ...doc.nodes }
  const oldParent = nodeOf(doc, node.parentId)
  if (oldParent) {
    nodes[oldParent.id] = {
      ...oldParent,
      children: without(oldParent.children, id),
    }
  }
  nodes[id] = { ...node, parentId: parent.id }
  nodes[parent.id] = { ...parent, children: [...parent.children, id] }
  return { ...doc, nodes }
}

// Puts an element's children in the order given. Only the order can
// change: ids that aren't its children are dropped, and children the list
// doesn't mention (someone else just added them) stay, at the end.
function orderChildren(doc: UiDocument, id: NodeId, list: unknown): UiDocument {
  const node = nodeOf(doc, id)
  if (!node || !Array.isArray(list)) return doc
  const wanted = [...new Set(list)].filter(
    (child): child is NodeId => nodeOf(doc, child)?.parentId === id,
  )
  const children = [
    ...wanted,
    ...node.children.filter((child) => !wanted.includes(child)),
  ]
  if (children.every((child, i) => child === node.children[i])) return doc
  return { ...doc, nodes: { ...doc.nodes, [id]: { ...node, children } } }
}

/**
 * Applies changes that came from someone else's browser, and checks the
 * result the way an opened project file is checked (model/project.ts):
 * nothing in the changes is trusted. Throws a ProjectFileError if the
 * result isn't a sound document; then none of them should be used.
 *
 * Unchanged parts of the result are the same objects as in `doc`, so the
 * editor only redraws what changed.
 */
export function applyChecked(doc: UiDocument, changes: Change[]): UiDocument {
  const candidate = applyChanges(doc, changes)
  if (candidate === doc) return doc
  // Pictures that didn't change were checked when they arrived.
  const checked = checkDocument(candidate, doc.images)
  // Which page you're looking at is yours: it isn't part of a checked
  // document, so it's carried over.
  for (const node of Object.values(doc.nodes)) {
    const same = checked.nodes[node.id]
    if (node.shownPage && same) same.shownPage = node.shownPage
  }
  return keepSame(doc, checked)
}

/**
 * `after`, but with every part that holds the same data as in `before`
 * swapped for `before`'s own object. The editor decides what to redraw by
 * asking "is this the same object as last time?", so this keeps a freshly
 * built document from redrawing everything.
 */
export function keepSame<T>(before: unknown, after: T): T {
  if (before === after) return after
  if (Array.isArray(before) && Array.isArray(after)) {
    const items = after.map((item, i) => keepSame(before[i], item))
    const same =
      items.length === before.length && items.every((x, i) => x === before[i])
    return (same ? before : items) as T
  }
  if (isRecord(before) && isRecord(after)) {
    const result: JsonRecord = {}
    let same = Object.keys(after).length === Object.keys(before).length
    for (const [key, value] of Object.entries(after)) {
      const old = Object.hasOwn(before, key) ? before[key] : undefined
      result[key] = keepSame(old, value)
      if (result[key] !== old) same = false
    }
    return (same ? before : result) as T
  }
  return after
}

/**
 * `after`, made ready to take `before`'s place on screen: it keeps which
 * page you're looking at (yours, never part of a saved document), and
 * every unchanged part is `before`'s own object (see keepSame).
 */
export function inPlaceOf(before: UiDocument, after: UiDocument): UiDocument {
  const nodes = { ...after.nodes }
  for (const node of Object.values(before.nodes)) {
    const same = nodes[node.id]
    if (node.shownPage && same && same.shownPage !== node.shownPage) {
      nodes[node.id] = { ...same, shownPage: node.shownPage }
    }
  }
  return keepSame(before, { ...after, nodes })
}

// ---------- Reading received changes ----------

// Limits on what's accepted from other browsers.
const MAX_CHANGES = 20_000
const MAX_PATH_LENGTH = 8
const TOP_LEVEL = ['nodes', 'images', 'logic', 'animations']

// One step of an address. Each becomes the key of an object, and a key
// like "__proto__" would change how that object behaves instead of adding
// an entry (prototype pollution), so only simple names are accepted.
function isSafeKey(key: unknown): key is string {
  return (
    typeof key === 'string' &&
    /^[\w-]{1,100}$/.test(key) &&
    !(key in Object.prototype)
  )
}

/**
 * A received list of changes, with its shape checked, or null if it isn't
 * one. (What the changes do to the document is checked by applyChecked.)
 */
export function readChanges(payload: unknown): Change[] | null {
  if (!Array.isArray(payload) || payload.length > MAX_CHANGES) return null
  const changes: Change[] = []
  for (const item of payload) {
    if (!isRecord(item) || !Array.isArray(item.path)) return null
    const path = item.path as unknown[]
    if (path.length < 1 || path.length > MAX_PATH_LENGTH) return null
    if (!path.every(isSafeKey) || !TOP_LEVEL.includes(path[0])) return null
    // Only logic, animations and images can be replaced whole.
    if (path.length === 1 && path[0] === 'nodes') return null
    // null is a value too (a size limit of "none"); only a missing value
    // means "remove".
    changes.push(
      item.value === undefined ? { path } : { path, value: item.value },
    )
  }
  return changes
}
