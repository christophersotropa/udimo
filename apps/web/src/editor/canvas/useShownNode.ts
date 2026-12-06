import { useMemo } from 'react'
import { nodeInLook } from '../../model/states.ts'
import type { NodeId } from '../../model/types.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { useViewStore } from '../../store/viewStore.ts'

// An element as the canvas should draw it: as it's stored, at the open
// timeline's playhead if its animation moves the element, and in its hover
// or pressed look while that look is being previewed (Properties' Hover
// and press section). The look preview only counts while the element is
// the one selected, so it can't linger after you click away.
export function useShownNode(id: NodeId) {
  const node = useDocumentStore((state) => state.document.nodes[id])
  const onlySelected = useDocumentStore(
    (state) => state.selection.length === 1 && state.selection[0] === id,
  )
  const look = useViewStore((state) =>
    state.statePreview?.id === id ? state.statePreview.look : null,
  )
  // This element's properties at the timeline's playhead, if the open
  // timeline's animation moves it. (Only animated elements get a new
  // object here as the playhead moves, so only they redraw.)
  const posed = useViewStore((state) => state.animationPreview?.pose[id])
  return useMemo(() => {
    if (!node) return node
    const animated = posed
      ? { ...node, props: { ...node.props, ...posed } }
      : node
    return look && onlySelected ? nodeInLook(animated, look) : animated
  }, [node, posed, look, onlySelected])
}
