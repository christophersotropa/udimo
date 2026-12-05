import { createDocumentStore } from '../store/documentStore.ts'
import type { GraphNode, GraphNodeKind, LogicGraph } from './graph.ts'
import type { NodeId, UiAnimation, UiDocument } from './types.ts'

// Shared test setup for the logic graph (not used by the app): a small shop
// UI, and a quick way to write a graph for it.

// ScreenGui > Shop (Frame) > BuyButton (TextButton), and a ShopWindow
// (Frame) after Shop.
export function shopDocument() {
  const store = createDocumentStore()
  const { addNode, renameNode } = store.getState()
  const rootId = store.getState().document.rootId
  const shop = addNode(rootId, 'Frame')
  renameNode(shop, 'Shop')
  const buy = addNode(shop, 'TextButton')
  renameNode(buy, 'BuyButton')
  const window = addNode(rootId, 'Frame')
  renameNode(window, 'ShopWindow')
  return { doc: store.getState().document, store, shop, buy, window }
}

// A graph from a list of [kind, element] pairs, each wired to the next
// (g1 → g2 → …), so a list reads like the chain it makes. Placed in a row.
export function chain(
  ...steps: [kind: GraphNodeKind, element: NodeId | null][]
): LogicGraph {
  const nodes: Record<string, GraphNode> = {}
  steps.forEach(([kind, element], i) => {
    const id = `g${i + 1}`
    nodes[id] = { id, kind, at: { x: i * 200, y: 0 }, element }
  })
  const wires = steps.slice(1).map((_, i) => ({
    id: `w${i + 1}`,
    from: `g${i + 1}`,
    to: `g${i + 2}`,
  }))
  return { nodes, wires }
}

// Several graphs side by side in one (their ids made distinct).
export function together(...graphs: LogicGraph[]): LogicGraph {
  const merged: LogicGraph = { nodes: {}, wires: [] }
  graphs.forEach((graph, n) => {
    const rename = (id: string) => `${id}_${n}`
    for (const node of Object.values(graph.nodes)) {
      merged.nodes[rename(node.id)] = { ...node, id: rename(node.id) }
    }
    for (const wire of graph.wires) {
      merged.wires.push({
        id: rename(wire.id),
        from: rename(wire.from),
        to: rename(wire.to),
      })
    }
  })
  return merged
}

export const withLogic = (doc: UiDocument, logic: LogicGraph): UiDocument => ({
  ...doc,
  logic,
})

// A graph node for tests, with settings.
export const node = (
  id: string,
  kind: GraphNodeKind,
  settings?: GraphNode['settings'],
  element: NodeId | null = null,
): GraphNode => ({
  id,
  kind,
  at: { x: 0, y: 0 },
  element,
  ...(settings && { settings }),
})

// A wire for tests: "g1 → g2", or with pins.
export const wire = (
  from: string,
  to: string,
  fromPin?: string,
  toPin?: string,
) => ({
  id: `${from}-${fromPin ?? 'next'}-${to}-${toPin ?? 'in'}`,
  from,
  to,
  ...(fromPin && { fromPin }),
  ...(toPin && { toPin }),
})

// The shop with an animation that slides ShopWindow in: Position to the
// middle by 0.3 s (Quad Out), then a little bounce up by 0.5 s.
export function slideInDocument() {
  const shop = shopDocument()
  const animation: UiAnimation = {
    id: 'a1',
    name: 'SlideIn',
    loop: false,
    tracks: [
      {
        id: 't1',
        element: shop.window,
        property: 'Position',
        keyframes: [
          {
            id: 'k2',
            time: 0.5,
            value: { xs: 0.5, xo: 0, ys: 0.45, yo: 0 },
            easingStyle: 'Back',
            easingDirection: 'Out',
          },
          {
            id: 'k1',
            time: 0.3,
            value: { xs: 0.5, xo: 0, ys: 0.5, yo: 0 },
            easingStyle: 'Quad',
            easingDirection: 'Out',
          },
        ],
      },
    ],
  }
  return {
    ...shop,
    animation,
    doc: { ...shop.doc, animations: { a1: animation } } as UiDocument,
  }
}
