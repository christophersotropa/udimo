import { CloudError } from '../cloud/projects.ts'
import { loadSharedProject, withoutShareToken } from '../cloud/sharing.ts'
import { supabase } from '../lib/supabase.ts'
import { createEmptyDocument } from '../model/document.ts'
import { useAuthStore } from '../store/authStore.ts'
import {
  getBrowserStorage,
  loadAutosave,
  startAutosave,
  writeAutosave,
} from '../store/autosave.ts'
import { cloud } from '../store/cloud.ts'
import { useDocumentStore } from '../store/documentStore.ts'
import { useShareView } from '../store/shareView.ts'
import { useViewStore } from '../store/viewStore.ts'
import { createSampleDocument } from './sampleDocument.ts'

// Opening the editor: your own design as usual, or a shared link's project
// (view only). The rule for a shared link: nothing about it is saved
// anywhere, not over your design in this browser (local autosave isn't
// started) and not over your open cloud project (the cloud sync is paused),
// until you choose Make a copy.

let autosaveStarted = false

// Local autosave, from now on. Only once.
function startLocalAutosave() {
  if (autosaveStarted) return
  autosaveStarted = true
  const storage = getBrowserStorage()
  const { setSaveStatus } = useViewStore.getState()
  if (storage)
    startAutosave(useDocumentStore, storage, undefined, setSaveStatus)
  else setSaveStatus('off')
}

/** The usual start: your autosaved work, or the starter layout. */
export function openLocalDesign() {
  const storage = getBrowserStorage()
  const saved = storage ? loadAutosave(storage) : null
  useDocumentStore.getState().loadDocument(saved ?? createSampleDocument())
  startLocalAutosave()
}

/** Opens a shared link's project, view only. */
export function openSharedLink(token: string) {
  const documents = useDocumentStore.getState()
  documents.setReadOnly(true)
  documents.loadDocument(createEmptyDocument()) // while it loads
  useShareView.setState({ view: { status: 'loading' } })
  if (!supabase) return
  loadSharedProject(supabase, token)
    .then(({ name, document }) => {
      useDocumentStore.getState().loadDocument(document)
      useShareView.setState({ view: { status: 'ready', name } })
    })
    .catch((error: unknown) => {
      useShareView.setState({
        view: {
          status: 'failed',
          error:
            error instanceof CloudError
              ? error.message
              : 'Couldn’t open this link. Check your connection.',
        },
      })
    })
}

/**
 * Back to your own design: the same address without the link, loaded
 * fresh, so everything starts as on any other visit.
 */
export function leaveSharedLink() {
  window.location.assign(withoutShareToken(window.location.href))
}

/**
 * Makes the shared project your own design: saved in this browser, and in
 * your cloud as a new project when you're signed in. Asks first if that
 * would replace a design in this browser that isn't safe in the cloud.
 */
export async function makeCopy() {
  const storage = getBrowserStorage()
  const saved = storage ? loadAutosave(storage) : null
  const link = cloud?.state.getState().link
  const safeInCloud = !!link && !link.dirty
  const hasWork = !!saved && saved.nodes[saved.rootId].children.length > 0
  if (
    hasWork &&
    !safeInCloud &&
    !window.confirm(
      'Making a copy replaces the design saved in this browser. ' +
        'Use File › Save project first if you want to keep it. Continue?',
    )
  ) {
    return
  }

  // From here it's your design: not the cloud project that was open.
  cloud?.unlink()
  useDocumentStore.getState().setReadOnly(false)
  useShareView.setState({ view: null })
  window.history.replaceState(
    window.history.state,
    '',
    withoutShareToken(window.location.href),
  )
  // Saved here now (autosave itself only saves after an edit).
  try {
    if (storage) writeAutosave(storage, useDocumentStore.getState().document)
  } catch {
    // Storage full or blocked: the status bar will say so on the next edit.
  }
  startLocalAutosave()
  if (useAuthStore.getState().status === 'signedIn') await cloud?.saveNow()
}
