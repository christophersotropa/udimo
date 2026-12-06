import { describe, expect, it } from 'vitest'
import type { LogicGraph } from './graph.ts'
import { copyGraphItems, fragmentCorner } from './graphClipboard.ts'
import { node, wire } from './testGraphs.ts'

// a → b → c, with a comment box.
function graph(): LogicGraph {
  const a = { ...node('a', 'Activated'), at: { x: 100, y: 50 } }
  const b = { ...node('b', 'Show'), at: { x: 300, y: 50 } }
  const c = { ...node('c', 'Hide'), at: { x: 500, y: 50 } }
  return {
    nodes: { a, b, c },
    wires: [wire('a', 'b'), wire('b', 'c')],
    comments: {
      k: {
        id: 'k',
        title: 'Shop',
        color: 'blue',
        at: { x: 60, y: 0 },
        size: { width: 500, height: 200 },
      },
    },
  }
}

describe('copyGraphItems', () => {
  it('keeps the wires between what’s copied, and drops the rest', () => {
    const fragment = copyGraphItems(graph(), ['a', 'b'])!
    expect(fragment.nodes.map((n) => n.id)).toEqual(['a', 'b'])
    // a → b stays; b → c led out of the copy, so it's left behind.
    expect(fragment.wires.map((w) => [w.from, w.to])).toEqual([['a', 'b']])
    expect(fragment.comments).toEqual([])
  })

  it('copies comment boxes, and copies rather than shares', () => {
    const source = graph()
    const fragment = copyGraphItems(source, ['k', 'c'])!
    expect(fragment.comments.map((c) => c.title)).toEqual(['Shop'])
    fragment.nodes[0].at.x = 999
    expect(source.nodes.c.at.x).toBe(500)
  })

  it('is null when nothing copyable is selected', () => {
    expect(copyGraphItems(graph(), ['gone'])).toBeNull()
  })

  it('finds a fragment’s top-left corner', () => {
    expect(fragmentCorner(copyGraphItems(graph(), ['b', 'k'])!)).toEqual({
      x: 60,
      y: 0,
    })
  })
})
