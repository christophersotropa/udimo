import { createStore, type StoreApi } from 'zustand/vanilla'
import {
  CloudError,
  ProjectGoneError,
  type CloudProject,
  type CloudProjectSummary,
  type SaveResult,
} from '../cloud/projects.ts'
import type { VersionKind } from '../cloud/versions.ts'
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
  /**
   * The account that has it open here: its owner, or an editor of a shared
   * project. Syncing only runs while they're signed in.
   */
  userId: string
  /** True when it's someone else's project that you joined as an editor. */
  shared: boolean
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
  /** Version history (src/cloud/versions.ts). */
  addVersion: (
    projectId: string,
    document: UiDocument,
    kind: VersionKind,
    thumbnail?: string,
  ) => Promise<void>
  loadVersion: (id: string) => Promise<UiDocument>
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
  /** How often autosave also adds a version to the history. */
  versionEveryMs?: number
  /**
   * True while syncing must not happen at all: while viewing a shared link,
   * whose design isn't the linked project's and must never be saved over it.
   */
  paused?: () => boolean
  /**
   * Called after each save with the time the database gave it, so the
   * other people in the project can be told (see adoptSave), and with the
   * document that was saved.
   */
  onSaved?: (projectId: string, updatedAt: string, saved: UiDocument) => void
  /**
   * True while edits are being exchanged live with the other people in
   * the project (store/liveEdits.ts). Then a save that's refused because
   * someone else just saved is simply tried again: your design already
   * holds their edits, so nothing of theirs is overwritten.
   */
  together?: () => boolean
  /**
   * Called when the open project turns out to be gone for this account
   * (deleted, or they were removed from it), after the design was unlinked.
   */
  onLostAccess?: () => void
  /**
   * Called when the design has just become a new cloud project, before
   * it's linked: the design's local comments are carried over then
   * (store/comments.ts). Expected to handle its own errors.
   */
  onCreated?: (projectId: string) => Promise<void>
}

export const CLOUD_LINK_KEY = 'udimo:cloud-link'
// Longer than local autosave's half second: each cloud save is a network
// request, and a pause of two seconds is still well before you'd close a tab.
const CLOUD_SAVE_DELAY_MS = 2000
// Taking a picture copies the whole canvas, which takes a moment, so
// autosave only does it once a minute. Save to cloud always does.
const THUMBNAIL_EVERY_MS = 60_000
// Autosave adds a version at most every ten minutes; Save to cloud always
// adds one. The database keeps the newest 50 of each project.
const VERSION_EVERY_MS = 10 * 60_000
// How many times a refused save is tried again while editing together.
const SAVE_RETRIES = 2

export type CloudSync = ReturnType<typeof createCloudSync>

export function createCloudSync({
  documents,
  api,
  userId,
  storage = null,
  delayMs = CLOUD_SAVE_DELAY_MS,
  thumbnail,
  thumbnailEveryMs = THUMBNAIL_EVERY_MS,
  versionEveryMs = VERSION_EVERY_MS,
  paused = () => false,
  onSaved,
  together = () => false,
  onLostAccess,
  onCreated,
}: CloudSyncOptions) {
  const state: StoreApi<CloudState> = createStore<CloudState>()(() => ({
    link: readLink(storage),
    status: 'idle',
    error: null,
  }))

  let timer: ReturnType<typeof setTimeout> | undefined
  let saving = false // a save request is on its way
  let again = false // edits came in during it: save once more after
  let editedSince = false // you edited since the last save began
  let creating = false // a new project is being made (Save to cloud)
  // When the open project's picture was last updated; null means not since
  // it was opened, so the next save updates it.
  let pictureAt: number | null = null
  // When autosave last added a version; null: not since it was opened.
  let versionAt: number | null = null

  const versionDue = () =>
    versionAt === null || Date.now() - versionAt >= versionEveryMs

  // Adds a version to the history. A failure is only logged: the project
  // itself is saved, and the next version will be along soon.
  async function addVersion(
    projectId: string,
    document: UiDocument,
    kind: VersionKind,
    thumbnail?: string,
  ) {
    try {
      await api.addVersion(projectId, document, kind, thumbnail)
      versionAt = Date.now()
    } catch (error) {
      console.warn('Udimo: couldn’t add a version to the history.', error)
    }
  }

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

  // Syncing runs only for a linked design, while its user is signed in,
  // and not while a conflict waits for your choice.
  function active(): CloudLink | null {
    const { link, status } = get()
    if (!link || status === 'conflict' || userId() !== link.userId) return null
    if (paused()) return null
    return link
  }

  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(() => void save(), delayMs)
  }

  // Saves the open design to its project. `version` adds a version of that
  // kind to the history; without it, autosave adds one when it's due.
  async function save({
    forcePicture = false,
    version,
  }: { forcePicture?: boolean; version?: VersionKind } = {}): Promise<void> {
    timer = undefined
    const link = active()
    if (!link) return
    if (saving) {
      again = true
      return
    }
    saving = true
    again = false
    editedSince = false
    const document = documents.getState().document
    state.setState({ status: 'saving', error: null })
    try {
      const kind = version ?? (versionDue() ? 'auto' : undefined)
      // Every version gets a picture, for the History dialog.
      const taken = await picture(forcePicture || kind !== undefined)
      let result = await api.save(
        link.projectId,
        document,
        // The newest time known: a teammate's save may have been heard of
        // while the picture was taken (adoptSave).
        get().link?.updatedAt ?? link.updatedAt,
        taken,
      )
      // Editing together, a refusal usually means a teammate saved a
      // moment ago. Find out the time of their save and try again.
      for (let tries = 0; tries < SAVE_RETRIES; tries++) {
        if (result.status !== 'conflict' || !together()) break
        const newest = await api.load(link.projectId)
        result = await api.save(
          link.projectId,
          document,
          newest.updatedAt,
          taken,
        )
      }
      // Opened another project (or a new design) while this was saving?
      // Then this answer is about a design that's no longer open.
      if (get().link?.projectId !== link.projectId) return
      if (result.status === 'conflict') {
        state.setState({ status: 'conflict' })
        return
      }
      if (kind) await addVersion(link.projectId, document, kind, taken)
      // Edits of your own made while it was saving still need a save. (A
      // teammate's don't: their browser saves those.)
      const changedSince =
        editedSince && documents.getState().document !== document
      setLink({
        ...link,
        updatedAt: result.project.updatedAt,
        dirty: changedSince,
      })
      state.setState({ status: 'saved' })
      onSaved?.(link.projectId, result.project.updatedAt, document)
      if (changedSince || again) schedule()
    } catch (error) {
      if (get().link?.projectId !== link.projectId) return
      if (error instanceof ProjectGoneError) lostAccess()
      else state.setState({ status: 'failed', error: messageOf(error) })
    } finally {
      saving = false
    }
  }

  // After every edit: mark the link as having unsaved changes, and (when
  // syncing) save after a pause. Selection changes don't touch the
  // document, so they're skipped, like local autosave.
  const unsubscribe = documents.subscribe((now, before) => {
    if (now.document === before.document) return
    // A change someone else made (live editing): their browser saves it.
    if (now.document === now.remoteDocument) return
    if (paused()) return // a shared link's design: not this project's
    editedSince = true
    // Marked even while signed out, so signing back in saves it (resume).
    const { link, status } = get()
    if (!link || status === 'conflict') return
    if (!link.dirty) setLink({ ...link, dirty: true })
    if (active()) schedule()
  })

  /** Saves to the cloud now: a new project if the design isn't one yet. */
  async function saveNow(): Promise<void> {
    const user = userId()
    if (!user || paused()) return
    const link = get().link
    if (link && link.userId === user) {
      if (get().status === 'conflict') return // choose first
      clearTimeout(timer)
      return save({ forcePicture: true, version: 'manual' })
    }
    if (creating) return // a second click while the first is on its way
    creating = true
    const document = documents.getState().document
    state.setState({ status: 'saving', error: null })
    try {
      const taken = await picture(true)
      const project = await api.create(document, taken)
      await addVersion(project.id, document, 'manual', taken) // the first
      await onCreated?.(project.id)
      setLink({
        projectId: project.id,
        userId: user,
        shared: false,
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
      userId: user,
      shared: project.ownerId !== user,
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
    versionAt = null
    setLink(null)
    state.setState({ status: 'idle', error: null })
  }

  /**
   * Restores a version from the history. Nothing is lost: your current
   * design is added to the history first ("before-restore"), then the old
   * version becomes the design and is saved as a new version ("restored").
   */
  async function restore(versionId: string): Promise<void> {
    const link = active()
    if (!link) return
    if (saving || creating) {
      throw new CloudError('Still saving. Try again in a moment.')
    }
    clearTimeout(timer)
    state.setState({ status: 'saving', error: null })
    try {
      const old = await api.loadVersion(versionId)
      // If this fails, nothing has changed yet: the restore stops here.
      await api.addVersion(
        link.projectId,
        documents.getState().document,
        'before-restore',
        await picture(true),
      )
      documents.getState().loadDocument(old) // marks it as unsaved...
      clearTimeout(timer) // ...but it's saved just below, not after a pause
    } catch (error) {
      state.setState({ status: 'failed', error: messageOf(error) })
      throw error
    }
    await save({ forcePicture: true, version: 'restored' })
  }

  /**
   * Picks up after a sign-in (or the page opening): if this design has
   * unsaved cloud changes and its user is signed in, save them.
   */
  function resume() {
    const link = active()
    if (link?.dirty) schedule()
  }

  /**
   * Someone else in the project saved it, at `updatedAt`. Their save held
   * your edits too (they arrive live), so your next save should follow
   * theirs instead of being refused as a conflict.
   */
  function adoptSave(projectId: string, updatedAt: string) {
    const { link, status } = get()
    if (!link || link.projectId !== projectId || status === 'conflict') return
    // Only ever forwards: a note that arrives late must not undo a newer one.
    if (!(Date.parse(updatedAt) > Date.parse(link.updatedAt))) return
    setLink({ ...link, updatedAt })
  }

  /**
   * The saved project, loaded again, for catching up after a dropped
   * connection (store/liveEdits.ts). null when there's no project open
   * here or it can't be loaded right now.
   */
  async function loadSaved(): Promise<{
    document: UiDocument
    updatedAt: string
  } | null> {
    const link = active()
    if (!link) return null
    try {
      const project = await api.load(link.projectId)
      if (get().link?.projectId !== link.projectId) return null
      return { document: project.document, updatedAt: project.updatedAt }
    } catch (error) {
      if (
        error instanceof ProjectGoneError &&
        get().link?.projectId === link.projectId
      ) {
        lostAccess()
      }
      return null
    }
  }

  // The open project is gone for this account. The design stays open, as
  // a local one that's no longer any cloud project.
  function lostAccess() {
    unlink()
    onLostAccess?.()
  }

  /**
   * Asks the database whether the open project is still there for this
   * account, after a hint that it may not be (the owner removed someone).
   * If it's gone, the design is unlinked. A failed request changes nothing.
   */
  async function checkAccess(): Promise<void> {
    const link = get().link
    if (!link || userId() !== link.userId) return
    try {
      await api.load(link.projectId)
    } catch (error) {
      if (
        error instanceof ProjectGoneError &&
        get().link?.projectId === link.projectId
      ) {
        lostAccess()
      }
    }
  }

  /**
   * After catching up: the design is now the saved project as of
   * `updatedAt`, with (if `unsaved`) edits of yours on top that still need
   * saving.
   */
  function caughtUp(updatedAt: string, unsaved: boolean) {
    const link = active()
    if (!link) return
    setLink({ ...link, updatedAt, dirty: unsaved })
    if (unsaved) {
      editedSince = true
      schedule()
    }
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
    restore,
    unlink,
    resume,
    adoptSave,
    loadSaved,
    checkAccess,
    caughtUp,
    stop,
  }
}

function messageOf(error: unknown): string {
  if (error instanceof CloudError) return error.message
  return 'Couldn’t reach the cloud. Check your connection.'
}

/**
 * The cloud link saved in this browser, or null. Exported for the dashboard,
 * which shows whether this device's design is a cloud project.
 */
export function readLink(
  storage: Pick<Storage, 'getItem'> | null | undefined,
): CloudLink | null {
  try {
    const text = storage?.getItem(CLOUD_LINK_KEY)
    if (!text) return null
    const data: unknown = JSON.parse(text)
    if (typeof data !== 'object' || data === null) return null
    // Links saved before projects could be shared called this `ownerId`.
    const userId =
      'userId' in data ? data.userId : 'ownerId' in data ? data.ownerId : null
    if (
      'projectId' in data &&
      'updatedAt' in data &&
      typeof data.projectId === 'string' &&
      typeof userId === 'string' &&
      typeof data.updatedAt === 'string'
    ) {
      return {
        projectId: data.projectId,
        userId,
        shared: 'shared' in data && data.shared === true,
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
