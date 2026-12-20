import { CloudError } from '../cloud/projects.ts'
import { createEmptyDocument } from '../model/document.ts'
import { useAuthStore, whenAuthKnown } from '../store/authStore.ts'
import { cloud } from '../store/cloud.ts'
import { clearLocalComments } from '../store/comments.ts'
import { useDocumentStore } from '../store/documentStore.ts'
import { findTemplate } from './templates/index.ts'
import {
  type EditorRequest,
  readEditorRequest,
  withoutEditorRequest,
} from './editorRequest.ts'

// Carries out what the dashboard asked the editor to open (editorRequest.ts).
// Called from main.tsx after this device's design has loaded. The dashboard
// has already asked before replacing unsaved work, so nothing asks here.

/** Reads the request from the address, tidies the address, and opens it. */
export function openRequestFromAddress() {
  const request = readEditorRequest(window.location.search)
  if (!request) return
  // A reload shouldn't open it again (or make another new project).
  window.history.replaceState(
    window.history.state,
    '',
    withoutEditorRequest(window.location.href),
  )
  openRequest(request)
}

function openRequest(request: EditorRequest) {
  if (request.kind === 'blank' || request.kind === 'template') {
    const make =
      request.kind === 'blank'
        ? createEmptyDocument
        : findTemplate(request.id)?.make
    // A template id nobody knows (a mistyped address): open as usual.
    if (!make) return
    // A new design is no longer the old cloud project (as File › New does).
    cloud?.unlink()
    clearLocalComments() // they were about the old design
    useDocumentStore.getState().loadDocument(make())
    // Signed in, a new project is a cloud project from the start, so it's
    // on the dashboard next time.
    whenAuthKnown(() => {
      if (useAuthStore.getState().status === 'signedIn') void cloud?.saveNow()
    })
    return
  }
  if (request.kind === 'project') {
    whenAuthKnown(() => {
      if (!cloud || useAuthStore.getState().status !== 'signedIn') return
      if (cloud.state.getState().link?.projectId === request.id) return
      cloud.open(request.id).catch((thrown: unknown) => {
        cloud?.state.setState({
          status: 'failed',
          error:
            thrown instanceof CloudError
              ? thrown.message
              : 'Couldn’t open that project. Check your connection.',
        })
      })
    })
  }
}
