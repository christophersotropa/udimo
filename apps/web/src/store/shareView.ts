import { create } from 'zustand'

// Whether the editor is showing a shared link's project (view only), and
// how that's going. null: your own design, as usual. The steps that open a
// link and leave it are in app/shareLink.ts; this is only the state, so the
// cloud sync (store/cloud.ts) can check it without importing those.
export type ShareView =
  | { status: 'loading' }
  | { status: 'ready'; name: string }
  | { status: 'failed'; error: string }

export const useShareView = create<{ view: ShareView | null }>()(() => ({
  view: null,
}))

/** True while a shared link is open (or opening, or failed to). */
export const viewingShared = () => useShareView.getState().view !== null
