import { useMemo } from 'react'
import { nodeInLook } from '../../model/states.ts'
import type { NodeId } from '../../model/types.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { useViewStore } from '../../store/viewStore.ts'

// An element as the canvas should draw it: as it's stored, or in its hover
// or pressed look while that look is being previewed (Properties' Hover
// and press section). The preview only counts while the element is the
// one selected, so it can't linger after you click away.
export function useShownNode(id: NodeId) {
  const node = useDocumentStore((state) => state.document.nodes[id])
  const onlySelected = useDocumentStore(
    (state) => state.selection.length === 1 && state.selection[0] === id,
  )
  const look = useViewStore((state) =>
    state.statePreview?.id === id ? state.statePreview.look : null,
  )
  return useMemo(
    () => (node && look && onlySelected ? nodeInLook(node, look) : node),
    [node, look, onlySelected],
  )
}
