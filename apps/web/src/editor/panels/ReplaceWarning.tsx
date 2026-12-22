import { useDocumentStore } from '../../store/documentStore.ts'
import { saveProject } from '../topbar/projectFiles.ts'
import { ReplaceDialog } from '../ui/ReplaceDialog.tsx'
import { useReplaceQuestion } from './confirmReplace.ts'

// The editor's "Replace this design?" dialog, shown while confirmReplace()
// is waiting for an answer. Closing it any way (Cancel, Escape, a click
// outside) answers no.
export function ReplaceWarning() {
  const answer = useReplaceQuestion((state) => state.answer)
  const name = useDocumentStore(
    (state) => state.document.nodes[state.document.rootId].name,
  )
  return (
    <ReplaceDialog
      name={answer ? name : null}
      onSaveCopy={saveProject}
      onConfirm={() => answer?.(true)}
      onClose={() => answer?.(false)}
    />
  )
}
