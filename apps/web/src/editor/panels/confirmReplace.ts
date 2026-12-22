import { create } from 'zustand'
import { cloud } from '../../store/cloud.ts'
import { useDocumentStore } from '../../store/documentStore.ts'

// Replacing the document also clears undo, so ask first, unless there's
// nothing to lose: an empty ScreenGui, or a cloud project with every change
// saved to the cloud.
//
// The question is a dialog (ReplaceWarning.tsx), so the answer comes later:
// confirmReplace() returns a promise, and the dialog's buttons settle it.

/** The question that's open, if one is: `answer` settles it. */
export const useReplaceQuestion = create<{
  answer: ((replace: boolean) => void) | null
}>()(() => ({ answer: null }))

/** Resolves to true when the design may be replaced. */
export function confirmReplace(): Promise<boolean> {
  const doc = useDocumentStore.getState().document
  if (doc.nodes[doc.rootId].children.length === 0) return Promise.resolve(true)
  const synced = cloud?.state.getState()
  if (synced?.link && !synced.link.dirty && synced.status !== 'conflict') {
    return Promise.resolve(true)
  }
  // A question already open is answered "no": the newer one takes over.
  useReplaceQuestion.getState().answer?.(false)
  return new Promise((resolve) => {
    useReplaceQuestion.setState({
      answer: (replace) => {
        useReplaceQuestion.setState({ answer: null })
        resolve(replace)
      },
    })
  })
}
