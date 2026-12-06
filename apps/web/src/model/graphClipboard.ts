import {
  type GraphComment,
  type GraphNode,
  type GraphNodeId,
  type LogicGraph,
  type Wire,
} from './graph.ts'

// Copying and pasting parts of the logic graph. Plain TypeScript, no
// React.
//
// A fragment is the copied graph nodes and comment boxes, with the wires
// that run between them. A wire that led to something not copied is left
// behind: a pasted copy only joins up with itself, never with nodes it
// wasn't copied from. Pasting (the store's addGraphFragment) gives
// everything new ids.

export type GraphFragment = {
  nodes: GraphNode[]
  wires: Wire[]
  comments: GraphComment[]
}

// The selected graph nodes and comments (by id) as a fragment, or null if
// none of them is there.
export function copyGraphItems(
  graph: LogicGraph,
  ids: Iterable<string>,
): GraphFragment | null {
  const wanted = new Set(ids)
  const nodes = Object.values(graph.nodes).filter((n) => wanted.has(n.id))
  const comments = Object.values(graph.comments ?? {}).filter((c) =>
    wanted.has(c.id),
  )
  if (nodes.length === 0 && comments.length === 0) return null
  const copied = new Set<GraphNodeId>(nodes.map((n) => n.id))
  const wires = graph.wires.filter(
    (w) => copied.has(w.from) && copied.has(w.to),
  )
  return structuredClone({ nodes, wires, comments })
}

// A fragment's top-left corner (the smallest x and y of what's in it),
// so a paste can put it where the pointer is.
export function fragmentCorner(fragment: GraphFragment): {
  x: number
  y: number
} {
  const points = [
    ...fragment.nodes.map((n) => n.at),
    ...fragment.comments.map((c) => c.at),
  ]
  return {
    x: Math.min(...points.map((p) => p.x)),
    y: Math.min(...points.map((p) => p.y)),
  }
}
