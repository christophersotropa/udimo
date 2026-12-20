import { create, useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { createProject, loadProject, saveProject } from '../cloud/projects.ts'
import { captureThumbnail } from '../editor/canvas/thumbnail.ts'
import { addVersion, loadVersion } from '../cloud/versions.ts'
import { supabase } from '../lib/supabase.ts'
import { useAuthStore } from './authStore.ts'
import { getBrowserStorage } from './autosave.ts'
import { type CloudState, createCloudSync } from './cloudSync.ts'
import { viewingShared } from './shareView.ts'
import { useDocumentStore } from './documentStore.ts'
import type { UiDocument } from '../model/types.ts'

// The editor's one cloud sync (store/cloudSync.ts), wired to the real
// database, the signed-in user and this browser's storage. null when this
// copy of Udimo has no Supabase project: then there are no cloud features.
const client = supabase

// How cloud saving reaches live editing and comments. store/presence.ts
// and store/comments.ts fill these in (this file can't import them: they
// import this).
export const together = {
  /** Called after each cloud save, with the document that was saved. */
  afterSave: (_projectId: string, _updatedAt: string, _saved: UiDocument) => {},
  /** True while edits are being exchanged live. */
  isLive: () => false,
  /**
   * Called when the design has just become a cloud project, before it's
   * linked. store/comments.ts fills it in, to carry its comments over.
   */
  afterCreate: async (_projectId: string) => {},
}

export const cloud = client
  ? createCloudSync({
      documents: useDocumentStore,
      api: {
        create: (document, thumbnail) =>
          createProject(client, document, thumbnail),
        save: (id, document, expected, thumbnail) =>
          saveProject(client, id, document, expected, thumbnail),
        load: (id) => loadProject(client, id),
        addVersion: (projectId, document, kind, thumbnail) =>
          addVersion(client, projectId, document, kind, thumbnail),
        loadVersion: (id) => loadVersion(client, id),
      },
      userId: () => useAuthStore.getState().account?.id ?? null,
      storage: getBrowserStorage(),
      thumbnail: captureThumbnail,
      // A shared link's design is someone else's: never saved as yours.
      paused: viewingShared,
      onSaved: (projectId, updatedAt, saved) =>
        together.afterSave(projectId, updatedAt, saved),
      together: () => together.isLive(),
      // Removed from the project (or it was deleted): say so.
      onLostAccess: () => useCloudDialogs.getState().show('removed'),
      onCreated: (projectId) => together.afterCreate(projectId),
    })
  : null

// Signing in (or the page opening signed in) picks up any cloud changes
// left unsaved.
useAuthStore.subscribe((now, before) => {
  if (now.account?.id && now.account.id !== before.account?.id) {
    cloud?.resume()
  }
})

// For components: the cloud state, or an empty one without Supabase.
const noCloud = createStore<CloudState>()(() => ({
  link: null,
  status: 'idle',
  error: null,
}))
export function useCloud<T>(selector: (state: CloudState) => T): T {
  return useStore(cloud?.state ?? noCloud, selector)
}

/** Whether the open design is a cloud project being synced right now. */
export function cloudSyncing(state: CloudState): boolean {
  const user = useAuthStore.getState().account?.id
  return !!state.link && !!user && state.link.userId === user
}

// Which cloud dialog is showing: the project list (Open from cloud), the
// version history, or the conflict choice once it's been closed and reopened from the status
// bar. The conflict dialog also opens by itself when a conflict happens.
export type CloudDialog =
  'projects' | 'conflict' | 'history' | 'share' | 'removed'
interface CloudDialogs {
  open: CloudDialog | null
  show: (dialog: CloudDialog | null) => void
}
export const useCloudDialogs = create<CloudDialogs>()((set) => ({
  open: null,
  show: (open) => set({ open }),
}))

cloud?.state.subscribe((now, before) => {
  if (now.status === 'conflict' && before.status !== 'conflict') {
    useCloudDialogs.getState().show('conflict')
  }
})
