import { createStore, type StoreApi } from 'zustand/vanilla'
import {
  CloudError,
  type CloudProject,
  type CloudProjectSummary,
  type SaveResult,
} from '../cloud/projects.ts'
import type { UiDocument } from '../model/types.ts'
import type { DocumentStore } from './documentStore.ts'

// Cloud saves: which cloud project the open design belongs to (the "link"),
// and keeping that project up to date as you edit.
//
// It works like local autosave (store/autosave.ts), which keeps running
// underneath as a safety net: after each edit, wait for a pause, then save.
// The differences are that saving goes over the network (so it can fail, or
// still be running when the next edit comes) and that another tab may have
// saved the same project meanwhile. Then the save is refused ("conflict"),
// syncing pauses, and you choose: open the newer version, or keep yours as a
// new project. Nothing is ever silently overwritten.
//
// No React and no Supabase in here: the database calls, the signed-in user
// and the storage are handed in, so tests can use fakes (cloudSync.test.ts).

/** The cloud project the open design is saved to. */
export interface CloudLink {
  projectId: string
  /** Whose project it is. Syncing only runs while they're signed in. */
  ownerId: string
  /** When it was last saved (from the database): the conflict check. */
  updatedAt: string
  /** Edited since the last cloud save. Kept across reloads. */
  dirty: boolean
}

export type CloudStatus = 'idle' | 'saving' | 'saved' | 'failed' | 'conflict'

export interface CloudState {
  link: CloudLink | null
  status: CloudStatus
  error: string | null
}

/** The database calls (src/cloud/projects.ts, with the client filled in). */
export interface CloudApi {
  create: (
    document: UiDocument,
    thumbnail?: string,
  ) => Promise<CloudProjectSummary>
  save: (
    id: string,
    document: UiDocument,
    expectedUpdatedAt: string,
    thumbnail?: string,
  ) => Promise<SaveResult>
  load: (id: string) => Promise<CloudProject>
}

export interface CloudSyncOptions {
  documents: DocumentStore
  api: CloudApi
  /** The signed-in user's id, or null when signed out. */
  userId: () => string | null
  /** Where the link is kept across reloads (localStorage), if anywhere. */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
  delayMs?: number
  /**
   * Takes a small picture of the design (a data URL), or null when it
   * can't right now (the canvas isn't showing). Optional: without it,
   * projects are saved without pictures.
   */
  thumbnail?: () => Promise<string | null>
  /** How often autosave also updates the picture. */
  thumbnailEveryMs?: number
}

export const CLOUD_LINK_KEY = 'udimo:cloud-link'
// Longer than local autosave's half second: each cloud save is a network
// request, and a pause of two seconds is still well before you'd close a tab.
const CLOUD_SAVE_DELAY_MS = 2000
// Taking a picture copies the whole canvas, which takes a moment, so
// autosave only does it once a minute. Save to cloud always does.
const THUMBNAIL_EVERY_MS = 60_000

export type CloudSync = ReturnType<typeof createCloudSync>

export function createCloudSync({
  documents,
  api,
  userId,
  storage = null,
  delayMs = CLOUD_SAVE_DELAY_MS,
  thumbnail,
  thumbnailEveryMs = THUMBNAIL_EVERY_MS,
}: CloudSyncOptions) {
  const state: StoreApi<CloudState> = createStore<CloudState>()(() => ({
    link: readLink(storage),
    status: 'idle',
    error: null,
  }))

  let timer: ReturnType<typeof setTimeout> | undefined
  let saving = false // a save request is on its way
  let again = false // edits came in during it: save once more after
  let creating = false // a new project is being made (Save to cloud)
  // When the open project's picture was last updated; null means not since
  // it was opened, so the next save updates it.
  let pictureAt: number | null = null

  // A new picture, or undefined to keep the saved one: when it isn't due
  // (unless `force`), or can't be taken. Never stops a save.
  async function picture(force: boolean): Promise<string | undefined> {
    if (!thumbnail) return undefined
    const due = pictureAt === null || Date.now() - pictureAt >= thumbnailEveryMs
    if (!force && !due) return undefined
    try {
      const taken = await thumbnail()
      if (taken === null) return undefined
      pictureAt = Date.now()
      return taken
    } catch {
      return undefined
    }
  }

  const get = () => state.getState()
  const setLink = (link: CloudLink | null) => {
    state.setState({ link })
    writeLink(storage, link)
  }

  // Syncing runs only for a linked design, while its owner is signed in,
  // and not while a conflict waits for your choice.
  function active(): CloudLink | null {
    const { link, status } = get()
    if (!link || status === 'conflict' || userId() !== link.ownerId) return null
    return link
  }

  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(() => void save(), delayMs)
  }

  async function save(forcePicture = false): Promise<void> {
    timer = undefined
    const link = active()
    if (!link) return
    if (saving) {
      again = true
      return
    }
    saving = true
    again = false
    const document = documents.getState().document
    state.setState({ status: 'saving', error: null })
    try {
      const result = await api.save(
        link.projectId,
        document,
        link.updatedAt,
        await picture(forcePicture),
      )
      // Opened another project (or a new design) while this was saving?
      // Then this answer is about a design that's no longer open.
      if (get().link?.projectId !== link.projectId) return
      if (result.status === 'conflict') {
        state.setState({ status: 'conflict' })
        return
      }
      const changedSince = documents.getState().document !== document
      setLink({
        ...link,
        updatedAt: result.project.updatedAt,
        dirty: changedSince,
      })
      state.setState({ status: 'saved' })
      if (changedSince || again) schedule()
    } catch (error) {
      if (get().link?.projectId !== link.projectId) return
      state.setState({ status: 'failed', error: messageOf(error) })
    } finally {
      saving = false
    }
  }

  // After every edit: mark the link as having unsaved changes, and (when
  // syncing) save after a pause. Selection changes don't touch the document, so they're
  // skipped, like local autosave.
  const unsubscribe = documents.subscribe((now, before) => {
    if (now.document === before.document) return
    // Marked even while signed out, so signing back in saves it (resume).
    const { link, status } = get()
    if (!link || status === 'conflict') return
    if (!link.dirty) setLink({ ...link, dirty: true })
    if (active()) schedule()
  })

  /** Saves to the cloud now: a new project if the design isn't one yet. */
  async function saveNow(): Promise<void> {
    const user = userId()
    if (!user) return
    const link = get().link
    if (link && link.ownerId === user) {
      if (get().status === 'conflict') return // choose first
      clearTimeout(timer)
      return save(true)
    }
    if (creating) return // a second click while the first is on its way
    creating = true
    const document = documents.getState().document
    state.setState({ status: 'saving', error: null })
    try {
      const project = await api.create(document, await picture(true))
      setLink({
        projectId: project.id,
        ownerId: user,
        updatedAt: project.updatedAt,
        dirty: documents.getState().document !== document,
      })
      state.setState({ status: 'saved' })
      if (get().link?.dirty) schedule()
    } catch (error) {
      state.setState({ status: 'failed', error: messageOf(error) })
    } finally {
      creating = false
    }
  }

  /** Opens a cloud project in place of the current design. */
  async function open(id: string): Promise<void> {
    const user = userId()
    if (!user) return
    const project = await api.load(id) // a CloudError here is shown
    // Unlink first, so loading the document isn't taken as an edit to the
    // old project.
    unlink()
    documents.getState().loadDocument(project.document)
    setLink({
      projectId: project.id,
      ownerId: user,
      updatedAt: project.updatedAt,
      dirty: false,
    })
    state.setState({ status: 'saved', error: null })
  }

  /** After a conflict: replace your version with the newer cloud one. */
  async function openNewer(): Promise<void> {
    const link = get().link
    if (link) await open(link.projectId)
  }

  /** After a conflict: keep your version, saved as a new project. */
  async function keepMineAsNew(): Promise<void> {
    unlink()
    await saveNow()
  }

  /**
   * The design is no longer that cloud project: a new design, an opened
   * file or an import replaced it. The cloud copy stays as it was.
   */
  function unlink() {
    clearTimeout(timer)
    timer = undefined
    again = false
    pictureAt = null
    setLink(null)
    state.setState({ status: 'idle', error: null })
  }

  /**
   * Picks up after a sign-in (or the page opening): if this design has
   * unsaved cloud changes and its owner is signed in, save them.
   */
  function resume() {
    const link = active()
    if (link?.dirty) schedule()
  }

  /** Stops listening; for tests. */
  function stop() {
    clearTimeout(timer)
    unsubscribe()
  }

  return {
    state,
    saveNow,
    open,
    openNewer,
    keepMineAsNew,
    unlink,
    resume,
    stop,
  }
}

function messageOf(error: unknown): string {
  if (error instanceof CloudError) return error.message
  return 'Couldn’t reach the cloud. Check your connection.'
}

function readLink(storage: CloudSyncOptions['storage']): CloudLink | null {
  try {
    const text = storage?.getItem(CLOUD_LINK_KEY)
    if (!text) return null
    const data: unknown = JSON.parse(text)
    if (
      typeof data === 'object' &&
      data !== null &&
      'projectId' in data &&
      'ownerId' in data &&
      'updatedAt' in data &&
      typeof data.projectId === 'string' &&
      typeof data.ownerId === 'string' &&
      typeof data.updatedAt === 'string'
    ) {
      return {
        projectId: data.projectId,
        ownerId: data.ownerId,
        updatedAt: data.updatedAt,
        dirty: 'dirty' in data && data.dirty === true,
      }
    }
  } catch {
    // A broken link is forgotten: the design is still saved locally.
  }
  return null
}

function writeLink(
  storage: CloudSyncOptions['storage'],
  link: CloudLink | null,
) {
  try {
    if (link) storage?.setItem(CLOUD_LINK_KEY, JSON.stringify(link))
    else storage?.removeItem(CLOUD_LINK_KEY)
  } catch {
    // Storage full or blocked: the link just won't survive a reload.
  }
}
