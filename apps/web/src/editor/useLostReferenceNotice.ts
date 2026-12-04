import { useEffect } from 'react'
import { type GraphNode, lostReferences } from '../model/graph.ts'
import type { UiDocument } from '../model/types.ts'
import { useDocumentStore } from '../store/documentStore.ts'
import { useViewStore } from '../store/viewStore.ts'

// Says so in the status bar when an edit takes away an element the logic
// graph uses (Delete, Cut, or an undo that removes it), since on the
// Design side you can't see the graph nodes it leaves without one. It
// watches every document change, so it catches them all in one place.
export function useLostReferenceNotice() {
  useEffect(
    () =>
      useDocumentStore.subscribe((state, previous) => {
        const before = previous.document
        const after = state.document
        if (before === after || !after.logic) return
        const lost = lostReferences(before, after)
        if (lost.length > 0) {
          useViewStore.getState().showNotice(lostReferenceNotice(before, lost))
        }
      }),
    [],
  )
}

// "“ShopWindow” was used by 2 logic nodes; they’re left out of the script
// (⌘Z to undo)". Several elements at once are counted, not named.
function lostReferenceNotice(before: UiDocument, lost: GraphNode[]): string {
  const elements = new Set(lost.map((node) => node.element!))
  const nodes =
    lost.length === 1 ? '1 logic node' : `${lost.length} logic nodes`
  const they = lost.length === 1 ? 'it’s' : 'they’re'
  const what =
    elements.size === 1
      ? `“${before.nodes[[...elements][0]].name}” was used by ${nodes}`
      : `${elements.size} elements used by ${nodes} are gone`
  return `${what}; ${they} left out of the script (⌘Z to undo)`
}
