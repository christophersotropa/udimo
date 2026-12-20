import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CloudError,
  ProjectGoneError,
  type SaveResult,
} from '../cloud/projects.ts'
import { createEmptyDocument } from '../model/document.ts'
import type { VersionKind } from '../cloud/versions.ts'
import type { UiDocument } from '../model/types.ts'
import { CLOUD_LINK_KEY, type CloudLink, createCloudSync } from './cloudSync.ts'
import { createDocumentStore } from './documentStore.ts'

// A fake "database": counts saves and answers with a new time each time.
function fakeApi() {
  let clock = 0
  const nextTime = () => `t${++clock}`
  const api = {
    create: vi.fn(async (_document: UiDocument, _thumbnail?: string) => ({
      id: 'p1',
      name: 'A',
      updatedAt: nextTime(),
      ownerId: 'me',
    })),
    save: vi.fn(
      async (
        id: string,
        _document: UiDocument,
        _expectedUpdatedAt: string,
        _thumbnail?: string,
      ): Promise<SaveResult> => ({
        status: 'saved',
        project: { id, name: 'A', updatedAt: nextTime(), ownerId: 'me' },
      }),
    ),
    addVersion: vi.fn(
      async (
        _projectId: string,
        _document: UiDocument,
        _kind: VersionKind,
        _thumbnail?: string,
      ) => {},
    ),
    loadVersion: vi.fn(async (_id: string) => named('Old version')),
    load: vi.fn(async (id: string) => ({
      id,
      name: 'Loaded',
      updatedAt: 'loaded-time',
      ownerId: 'me',
      document: named('Loaded'),
    })),
  }
  return api
}

function named(name: string): UiDocument {
  const document = createEmptyDocument()
  document.nodes[document.rootId].name = name
  return document
}

function fakeStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    items,
  }
}

const LINK: CloudLink = {
  projectId: 'p1',
  userId: 'me',
  shared: false,
  updatedAt: 't0',
  dirty: false,
}

function setup({
  api = fakeApi(),
  user = 'me' as string | null,
  link = null as CloudLink | null,
  thumbnail = undefined as (() => Promise<string | null>) | undefined,
  versionEveryMs = 10 * 60_000,
} = {}) {
  const documents = createDocumentStore()
  documents.getState().loadDocument(named('Start'))
  const storage = fakeStorage(
    link ? { [CLOUD_LINK_KEY]: JSON.stringify(link) } : {},
  )
  let currentUser = user
  const sync = createCloudSync({
    documents,
    api,
    userId: () => currentUser,
    storage,
    delayMs: 100,
    thumbnail,
    thumbnailEveryMs: 60_000,
    versionEveryMs,
  })
  const edit = (name = 'Edited') =>
    documents.getState().renameNode(documents.getState().document.rootId, name)
  const setUser = (id: string | null) => (currentUser = id)
  return { documents, storage, sync, api, edit, setUser }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('Save to cloud', () => {
  it('makes a new project and links the design to it', async () => {
    const { sync, api, storage } = setup()
    await sync.saveNow()
    expect(api.create).toHaveBeenCalledTimes(1)
    expect(sync.state.getState()).toMatchObject({
      status: 'saved',
      link: {
        projectId: 'p1',
        userId: 'me',
        shared: false,
        updatedAt: 't1',
        dirty: false,
      },
    })
    // Kept for the next visit.
    expect(JSON.parse(storage.items.get(CLOUD_LINK_KEY)!)).toMatchObject({
      projectId: 'p1',
    })
  })

  it('does nothing when signed out', async () => {
    const { sync, api } = setup({ user: null })
    await sync.saveNow()
    expect(api.create).not.toHaveBeenCalled()
  })

  it('makes only one project from a double click', async () => {
    const { sync, api } = setup()
    await Promise.all([sync.saveNow(), sync.saveNow()])
    expect(api.create).toHaveBeenCalledTimes(1)
  })

  it('shows a failure and keeps the design unlinked', async () => {
    const api = fakeApi()
    api.create.mockRejectedValueOnce(
      new CloudError('Couldn’t save this project. Too big.'),
    )
    const { sync } = setup({ api })
    await sync.saveNow()
    expect(sync.state.getState()).toMatchObject({
      status: 'failed',
      error: 'Couldn’t save this project. Too big.',
      link: null,
    })
  })
})

describe('cloud autosave', () => {
  it('saves once after a pause in editing', async () => {
    const { sync, api, edit } = setup({ link: LINK })
    edit('One')
    edit('Two')
    expect(sync.state.getState().link?.dirty).toBe(true)
    await vi.advanceTimersByTimeAsync(100)
    expect(api.save).toHaveBeenCalledTimes(1)
    expect(api.save.mock.calls[0][2]).toBe('t0') // the time it was opened
    expect(sync.state.getState()).toMatchObject({
      status: 'saved',
      link: { updatedAt: 't1', dirty: false },
    })
  })

  it('uses the new time for the next save', async () => {
    const { api, edit } = setup({ link: LINK })
    edit('One')
    await vi.advanceTimersByTimeAsync(100)
    edit('Two')
    await vi.advanceTimersByTimeAsync(100)
    expect(api.save.mock.calls[1][2]).toBe('t1')
  })

  it("doesn't save an unlinked design", async () => {
    const { api, edit } = setup()
    edit()
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).not.toHaveBeenCalled()
  })

  it('waits while signed out, then catches up on sign-in', async () => {
    const { sync, api, edit, setUser } = setup({ link: LINK, user: null })
    edit()
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).not.toHaveBeenCalled()
    setUser('me')
    sync.resume() // what signing in calls
    await vi.advanceTimersByTimeAsync(100)
    expect(api.save).toHaveBeenCalledTimes(1)
    expect(sync.state.getState().status).toBe('saved')
  })

  it('saves unsaved changes left from the last visit', async () => {
    const { api, sync } = setup({ link: { ...LINK, dirty: true } })
    sync.resume()
    await vi.advanceTimersByTimeAsync(100)
    expect(api.save).toHaveBeenCalledTimes(1)
  })

  it("never saves someone else's project", async () => {
    const { api, edit } = setup({ link: LINK, user: 'someone-else' })
    edit()
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).not.toHaveBeenCalled()
  })

  it('saves again when edits arrive during a save', async () => {
    let finish: (result: SaveResult) => void = () => {}
    const api = fakeApi()
    api.save.mockImplementationOnce(
      () => new Promise<SaveResult>((resolve) => (finish = resolve)),
    )
    const { edit } = setup({ api, link: LINK })
    edit('One')
    await vi.advanceTimersByTimeAsync(100) // first save starts, waits
    edit('Two') // edited while it's on its way
    finish({
      status: 'saved',
      project: { id: 'p1', name: 'A', updatedAt: 'tA', ownerId: 'me' },
    })
    await vi.advanceTimersByTimeAsync(100)
    expect(api.save).toHaveBeenCalledTimes(2)
    expect(api.save.mock.calls[1][2]).toBe('tA')
  })

  it('shows a failed save and retries on the next edit', async () => {
    const api = fakeApi()
    api.save.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { sync, edit } = setup({ api, link: LINK })
    edit('One')
    await vi.advanceTimersByTimeAsync(100)
    expect(sync.state.getState()).toMatchObject({
      status: 'failed',
      error: 'Couldn’t reach the cloud. Check your connection.',
      link: { dirty: true },
    })
    edit('Two')
    await vi.advanceTimersByTimeAsync(100)
    expect(sync.state.getState().status).toBe('saved')
  })
})

describe('a project changed somewhere else', () => {
  function conflicted() {
    const api = fakeApi()
    api.save.mockResolvedValueOnce({ status: 'conflict' })
    return setup({ api, link: LINK })
  }

  it('pauses syncing instead of overwriting', async () => {
    const { sync, api, edit } = conflicted()
    edit('Mine')
    await vi.advanceTimersByTimeAsync(100)
    expect(sync.state.getState().status).toBe('conflict')
    edit('More')
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).toHaveBeenCalledTimes(1) // paused
  })

  it('can open the newer version', async () => {
    const { sync, api, edit, documents } = conflicted()
    edit('Mine')
    await vi.advanceTimersByTimeAsync(100)
    await sync.openNewer()
    expect(api.load).toHaveBeenCalledWith('p1')
    const doc = documents.getState().document
    expect(doc.nodes[doc.rootId].name).toBe('Loaded')
    expect(sync.state.getState()).toMatchObject({
      status: 'saved',
      link: { updatedAt: 'loaded-time', dirty: false },
    })
  })

  it('can keep mine as a new project', async () => {
    const { sync, api, edit, documents } = conflicted()
    edit('Mine')
    await vi.advanceTimersByTimeAsync(100)
    await sync.keepMineAsNew()
    expect(api.create).toHaveBeenCalledTimes(1)
    const doc = documents.getState().document
    expect(doc.nodes[doc.rootId].name).toBe('Mine') // kept
    expect(sync.state.getState().status).toBe('saved')
  })
})

describe('opening and unlinking', () => {
  it('opens a project without saving it straight back', async () => {
    const { sync, api, documents } = setup({ link: LINK })
    await sync.open('p2')
    const doc = documents.getState().document
    expect(doc.nodes[doc.rootId].name).toBe('Loaded')
    expect(sync.state.getState().link).toMatchObject({
      projectId: 'p2',
      dirty: false,
    })
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).not.toHaveBeenCalled()
  })

  it("marks someone else's project as shared, and still saves it", async () => {
    const { sync, api, edit } = setup()
    api.load.mockResolvedValueOnce({
      id: 'p2',
      name: 'Theirs',
      updatedAt: 'loaded-time',
      ownerId: 'someone-else',
      document: named('Theirs'),
    })
    await sync.open('p2')
    expect(sync.state.getState().link).toMatchObject({
      userId: 'me',
      shared: true,
    })
    edit()
    await vi.advanceTimersByTimeAsync(100)
    expect(api.save).toHaveBeenCalledTimes(1)
  })

  it('reads a link saved before projects could be shared', () => {
    const { sync } = setup({
      // What an older Udimo wrote: `ownerId`, and no `shared`.
      link: {
        projectId: 'p1',
        ownerId: 'me',
        updatedAt: 't0',
        dirty: false,
      } as unknown as CloudLink,
    })
    expect(sync.state.getState().link).toEqual(LINK)
  })

  it('stops syncing after unlinking, and forgets the link', async () => {
    const { sync, api, edit, storage } = setup({ link: LINK })
    sync.unlink()
    edit()
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).not.toHaveBeenCalled()
    expect(storage.items.has(CLOUD_LINK_KEY)).toBe(false)
  })

  it('ignores a broken saved link', () => {
    const documents = createDocumentStore()
    const sync = createCloudSync({
      documents,
      api: fakeApi(),
      userId: () => 'me',
      storage: fakeStorage({ [CLOUD_LINK_KEY]: '{not json' }),
    })
    expect(sync.state.getState().link).toBeNull()
  })
})

describe('thumbnails', () => {
  const PICTURE = 'data:image/webp;base64,UklGRg=='
  const picture = () => vi.fn(async (): Promise<string | null> => PICTURE)

  it('sends a picture with Save to cloud', async () => {
    const thumbnail = picture()
    const { sync, api } = setup({ thumbnail })
    await sync.saveNow()
    expect(api.create).toHaveBeenCalledWith(expect.anything(), PICTURE)
  })

  it('updates the picture at most once a minute while autosaving', async () => {
    const thumbnail = picture()
    const { api, edit } = setup({ link: LINK, thumbnail })
    edit('One')
    await vi.advanceTimersByTimeAsync(100)
    expect(api.save.mock.calls[0][3]).toBe(PICTURE) // first save: due
    edit('Two')
    await vi.advanceTimersByTimeAsync(100)
    expect(api.save.mock.calls[1][3]).toBeUndefined() // kept
    await vi.advanceTimersByTimeAsync(60_000)
    edit('Three')
    await vi.advanceTimersByTimeAsync(100)
    expect(api.save.mock.calls[2][3]).toBe(PICTURE) // a minute later
    expect(thumbnail).toHaveBeenCalledTimes(2)
  })

  it('always takes a new picture for Save to cloud', async () => {
    const thumbnail = picture()
    const { sync, api, edit } = setup({ link: LINK, thumbnail })
    edit('One')
    await vi.advanceTimersByTimeAsync(100)
    await sync.saveNow()
    expect(api.save.mock.calls[1][3]).toBe(PICTURE)
  })

  it('keeps the old picture when none can be taken', async () => {
    const { api, edit } = setup({
      link: LINK,
      thumbnail: async () => null, // the Logic side is showing, say
    })
    edit()
    await vi.advanceTimersByTimeAsync(100)
    expect(api.save.mock.calls[0][3]).toBeUndefined()
  })

  it('still saves when taking the picture fails', async () => {
    const { sync, api, edit } = setup({
      link: LINK,
      thumbnail: async () => {
        throw new Error('canvas too big')
      },
    })
    edit()
    await vi.advanceTimersByTimeAsync(100)
    expect(api.save).toHaveBeenCalledTimes(1)
    expect(sync.state.getState().status).toBe('saved')
  })
})

describe('version history', () => {
  const rootName = (documents: ReturnType<typeof setup>['documents']) => {
    const doc = documents.getState().document
    return doc.nodes[doc.rootId].name
  }

  it('adds a version with Save to cloud, the first one included', async () => {
    const { sync, api } = setup()
    await sync.saveNow() // a new project
    await sync.saveNow() // saved again
    expect(api.addVersion.mock.calls.map((call) => call[2])).toEqual([
      'manual',
      'manual',
    ])
    expect(api.addVersion.mock.calls[0][0]).toBe('p1')
  })

  it('autosave adds one at first, then at most every ten minutes', async () => {
    const { api, edit } = setup({ link: LINK })
    edit('One')
    await vi.advanceTimersByTimeAsync(100)
    edit('Two')
    await vi.advanceTimersByTimeAsync(100)
    expect(api.addVersion).toHaveBeenCalledTimes(1)
    expect(api.addVersion.mock.calls[0][2]).toBe('auto')
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    edit('Three')
    await vi.advanceTimersByTimeAsync(100)
    expect(api.addVersion).toHaveBeenCalledTimes(2)
  })

  it('still saves the project when adding a version fails', async () => {
    const api = fakeApi()
    api.addVersion.mockRejectedValueOnce(new Error('offline'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { sync, edit } = setup({ api, link: LINK })
    edit()
    await vi.advanceTimersByTimeAsync(100)
    expect(api.save).toHaveBeenCalledTimes(1)
    expect(sync.state.getState().status).toBe('saved')
  })

  it('restores by keeping the current design first, then saving the old one', async () => {
    const { sync, api, edit, documents } = setup({ link: LINK })
    edit('Current')
    await vi.advanceTimersByTimeAsync(100)
    api.addVersion.mockClear()

    await sync.restore('v1')
    expect(api.loadVersion).toHaveBeenCalledWith('v1')
    const [before, restored] = api.addVersion.mock.calls
    expect(before[2]).toBe('before-restore')
    expect(before[1].nodes[before[1].rootId].name).toBe('Current')
    expect(restored[2]).toBe('restored')
    expect(rootName(documents)).toBe('Old version')
    // The project itself now holds the old version.
    const lastSave = api.save.mock.calls.at(-1)!
    expect(lastSave[1].nodes[lastSave[1].rootId].name).toBe('Old version')
    expect(sync.state.getState().status).toBe('saved')
  })

  it("doesn't touch the design if the current one can't be kept first", async () => {
    const api = fakeApi()
    api.addVersion.mockRejectedValueOnce(new CloudError('offline'))
    const { sync, edit, documents } = setup({ api, link: LINK })
    edit('Current')
    await expect(sync.restore('v1')).rejects.toThrow('offline')
    expect(rootName(documents)).toBe('Current')
  })
})

describe('paused (viewing a shared link)', () => {
  it('never marks, saves or creates while paused', async () => {
    const documents = createDocumentStore()
    const api = fakeApi()
    let paused = true
    const sync = createCloudSync({
      documents,
      api,
      userId: () => 'me',
      storage: fakeStorage({ [CLOUD_LINK_KEY]: JSON.stringify(LINK) }),
      delayMs: 100,
      paused: () => paused,
    })
    documents.getState().loadDocument(named('Someone else’s'))
    await vi.advanceTimersByTimeAsync(1000)
    await sync.saveNow()
    expect(api.save).not.toHaveBeenCalled()
    expect(api.create).not.toHaveBeenCalled()
    expect(sync.state.getState().link?.dirty).toBe(false)
    paused = false
    sync.resume()
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).not.toHaveBeenCalled() // nothing was marked unsaved
  })
})

describe('editing together', () => {
  const EARLIER = '2026-12-20T10:00:00.000Z'
  const LATER = '2026-12-20T10:05:00.000Z'
  const link = { ...LINK, updatedAt: EARLIER }
  // A change someone else made, as live editing applies it.
  const theirEdit = (documents: ReturnType<typeof createDocumentStore>) =>
    documents.getState().applyRemote(named('Theirs'))

  it("doesn't save a change someone else made: their browser does", async () => {
    const { sync, api, documents } = setup({ link })
    theirEdit(documents)
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).not.toHaveBeenCalled()
    expect(sync.state.getState().link?.dirty).toBe(false)
  })

  it('still saves your own edit made after theirs', async () => {
    const { api, documents, edit } = setup({ link })
    theirEdit(documents)
    edit()
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).toHaveBeenCalledTimes(1)
  })

  it('saves again after undoing back to a document that was theirs', async () => {
    const { api, documents, edit } = setup({ link })
    theirEdit(documents)
    edit()
    await vi.advanceTimersByTimeAsync(1000)
    documents.getState().undo()
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).toHaveBeenCalledTimes(2)
  })

  it("doesn't save again for their change that arrived during your save", async () => {
    const { api, documents, edit } = setup({ link })
    edit()
    await vi.advanceTimersByTimeAsync(100) // your save begins
    theirEdit(documents)
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).toHaveBeenCalledTimes(1)
  })

  it('tells whoever is listening after each save', async () => {
    const documents = createDocumentStore()
    const onSaved = vi.fn()
    createCloudSync({
      documents,
      api: fakeApi(),
      userId: () => 'me',
      storage: fakeStorage({ [CLOUD_LINK_KEY]: JSON.stringify(LINK) }),
      delayMs: 100,
      onSaved,
    })
    documents.getState().renameNode(documents.getState().document.rootId, 'New')
    await vi.advanceTimersByTimeAsync(1000)
    expect(onSaved).toHaveBeenCalledWith(
      'p1',
      't1',
      documents.getState().document,
    )
  })

  it("follows someone else's save, so the next one isn't refused", async () => {
    const { sync, api, edit } = setup({ link })
    sync.adoptSave('p1', LATER)
    expect(sync.state.getState().link?.updatedAt).toBe(LATER)
    edit()
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save.mock.calls[0][2]).toBe(LATER)
  })

  it('ignores a note that is older, or about another project', () => {
    const { sync } = setup({ link: { ...LINK, updatedAt: LATER } })
    sync.adoptSave('p1', EARLIER)
    sync.adoptSave('p2', '2027-01-01T00:00:00.000Z')
    expect(sync.state.getState().link?.updatedAt).toBe(LATER)
  })
})

describe('saving at the same moment as a teammate', () => {
  // The "database" refuses the first save: someone else just saved.
  function refusingOnce() {
    const api = fakeApi()
    api.save.mockImplementationOnce(async () => ({ status: 'conflict' }))
    return api
  }
  function setupTogether(api: ReturnType<typeof fakeApi>, together: boolean) {
    const documents = createDocumentStore()
    const sync = createCloudSync({
      documents,
      api,
      userId: () => 'me',
      storage: fakeStorage({ [CLOUD_LINK_KEY]: JSON.stringify(LINK) }),
      delayMs: 100,
      together: () => together,
    })
    const edit = () =>
      documents.getState().renameNode(documents.getState().document.rootId, 'X')
    return { sync, edit }
  }

  it('tries again with the time of their save, while editing together', async () => {
    const api = refusingOnce()
    const { sync, edit } = setupTogether(api, true)
    edit()
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).toHaveBeenCalledTimes(2)
    expect(api.save.mock.calls[1][2]).toBe('loaded-time')
    expect(sync.state.getState().status).toBe('saved')
  })

  it('still asks you to choose when you are not editing together', async () => {
    const api = refusingOnce()
    const { sync, edit } = setupTogether(api, false)
    edit()
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).toHaveBeenCalledTimes(1)
    expect(sync.state.getState().status).toBe('conflict')
  })

  it('gives up after a few tries', async () => {
    const api = fakeApi()
    api.save.mockImplementation(async () => ({ status: 'conflict' }))
    const { sync, edit } = setupTogether(api, true)
    edit()
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).toHaveBeenCalledTimes(3)
    expect(sync.state.getState().status).toBe('conflict')
  })
})

describe('catching up (live editing)', () => {
  it('loads the saved project of the open design', async () => {
    const { sync } = setup({ link: LINK })
    expect(await sync.loadSaved()).toMatchObject({ updatedAt: 'loaded-time' })
  })

  it('loads nothing without a project, or when it fails', async () => {
    expect(await setup().sync.loadSaved()).toBeNull()
    const api = fakeApi()
    api.load.mockRejectedValueOnce(new CloudError('offline'))
    expect(await setup({ api, link: LINK }).sync.loadSaved()).toBeNull()
  })

  it('follows the saved project and saves edits put back on top of it', async () => {
    const { sync, api } = setup({ link: LINK })
    sync.caughtUp('t9', true)
    expect(sync.state.getState().link).toMatchObject({
      updatedAt: 't9',
      dirty: true,
    })
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save.mock.calls[0][2]).toBe('t9')
  })

  it('has nothing to save when no edits were put back', async () => {
    const { sync, api } = setup({ link: { ...LINK, dirty: true } })
    sync.caughtUp('t9', false)
    expect(sync.state.getState().link?.dirty).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).not.toHaveBeenCalled()
  })
})

describe('removed from the project (or it was deleted)', () => {
  function setupLinked(api: ReturnType<typeof fakeApi>, together = false) {
    const documents = createDocumentStore()
    const onLostAccess = vi.fn()
    const sync = createCloudSync({
      documents,
      api,
      userId: () => 'me',
      storage: fakeStorage({ [CLOUD_LINK_KEY]: JSON.stringify(LINK) }),
      delayMs: 100,
      together: () => together,
      onLostAccess,
    })
    const edit = () =>
      documents.getState().renameNode(documents.getState().document.rootId, 'X')
    return { sync, documents, onLostAccess, edit }
  }
  const gone = () => new ProjectGoneError('This project no longer exists.')

  it('unlinks the design, which stays open, and says so', async () => {
    const api = fakeApi()
    api.load.mockRejectedValueOnce(gone())
    const { sync, documents, onLostAccess, edit } = setupLinked(api)
    edit()
    await sync.checkAccess()
    expect(sync.state.getState().link).toBeNull()
    expect(onLostAccess).toHaveBeenCalledTimes(1)
    expect(documents.getState().document.nodes.root.name).toBe('X')
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.save).not.toHaveBeenCalled() // nothing left to save to
  })

  it('changes nothing while the project is still there', async () => {
    const { sync, onLostAccess } = setupLinked(fakeApi())
    await sync.checkAccess()
    expect(sync.state.getState().link?.projectId).toBe('p1')
    expect(onLostAccess).not.toHaveBeenCalled()
  })

  it('changes nothing when the check itself fails', async () => {
    const api = fakeApi()
    api.load.mockRejectedValueOnce(new CloudError('offline'))
    const { sync, onLostAccess } = setupLinked(api)
    await sync.checkAccess()
    expect(sync.state.getState().link?.projectId).toBe('p1')
    expect(onLostAccess).not.toHaveBeenCalled()
  })

  it('is noticed when catching up', async () => {
    const api = fakeApi()
    api.load.mockRejectedValueOnce(gone())
    const { sync, onLostAccess } = setupLinked(api)
    expect(await sync.loadSaved()).toBeNull()
    expect(sync.state.getState().link).toBeNull()
    expect(onLostAccess).toHaveBeenCalledTimes(1)
  })

  it('is noticed when a save is refused while editing together', async () => {
    const api = fakeApi()
    api.save.mockImplementationOnce(async () => ({ status: 'conflict' }))
    api.load.mockRejectedValueOnce(gone())
    const { sync, onLostAccess, edit } = setupLinked(api, true)
    edit()
    await vi.advanceTimersByTimeAsync(1000)
    expect(sync.state.getState()).toMatchObject({ link: null, status: 'idle' })
    expect(onLostAccess).toHaveBeenCalledTimes(1)
  })
})
