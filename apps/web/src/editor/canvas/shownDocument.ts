import { posedDocument } from '../../model/animations.ts'
import type { UiDocument } from '../../model/types.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { useViewStore } from '../../store/viewStore.ts'

// The document as the canvas shows it: while the animation timeline is
// open, each animated element as it is at the playhead (see
// useShownNode). Dragging, resizing, snapping and the size label measure
// from this, so they work on what you see, not on the design hidden under
// the animation.
export function shownDocument(): UiDocument {
  const doc = useDocumentStore.getState().document
  const pose = useViewStore.getState().animationPreview?.pose
  return pose ? posedDocument(doc, pose) : doc
}
