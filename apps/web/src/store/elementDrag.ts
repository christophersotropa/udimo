import { create } from 'zustand'
import type { NodeId } from '../model/types.ts'

// An Explorer row dragged onto the logic graph, to use that element on a
// graph node. The Explorer's drag (useExplorerDrag) reports where the
// pointer is while it's over the graph; the Logic side (LogicEditor) draws
// what would happen and handles the drop. This small store is how they
// talk, since neither contains the other.

export type ElementDrag = {
  id: NodeId // the element being dragged
  x: number // the pointer, in page pixels
  y: number
}

export const useElementDrag = create<{ drag: ElementDrag | null }>(() => ({
  drag: null,
}))

// The attribute on the area that takes drops (the graph's pane).
export const ELEMENT_DROP_ATTRIBUTE = 'data-element-drop'

// True if the point on the page is over the drop area.
export function isOverElementDrop(x: number, y: number): boolean {
  return Boolean(
    document.elementFromPoint(x, y)?.closest(`[${ELEMENT_DROP_ATTRIBUTE}]`),
  )
}

// Where the dragged element is (null: not over the graph any more).
export function moveElementDrag(drag: ElementDrag | null) {
  useElementDrag.setState({ drag })
}

// What the Logic side does with a drop. One at a time: the graph that's
// showing sets it, and clears it when it goes away.
let dropHandler: ((drag: ElementDrag) => void) | null = null

export function setElementDropHandler(
  handler: (drag: ElementDrag) => void,
): () => void {
  dropHandler = handler
  return () => {
    if (dropHandler === handler) dropHandler = null
  }
}

// Lets go: hands the drag to the Logic side, if it's still over the graph.
export function dropElement() {
  const { drag } = useElementDrag.getState()
  useElementDrag.setState({ drag: null })
  if (drag) dropHandler?.(drag)
}
