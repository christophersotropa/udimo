import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CloudError, type SaveResult } from '../cloud/projects.ts'
import { createEmptyDocument } from '../model/document.ts'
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
    })),
    save: vi.fn(
      async (
        id: string,
        _document: UiDocument,
        _expectedUpdatedAt: string,
        _thumbnail?: string,
      ): Promise<SaveResult> => ({
        status: 'saved',
        project: { id, name: 'A', updatedAt: nextTime() },
      }),
    ),
    load: vi.fn(async (id: string) => ({
      id,
      name: 'Loaded',
      updatedAt: 'loaded-time',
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
  ownerId: 'me',
  updatedAt: 't0',
  dirty: false,
}

function setup({
  api = fakeApi(),
  user = 'me' as string | null,
  link = null as CloudLink | null,
  thumbnail = undefined as (() => Promise<string | null>) | undefined,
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
      link: { projectId: 'p1', ownerId: 'me', updatedAt: 't1', dirty: false },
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
      project: { id: 'p1', name: 'A', updatedAt: 'tA' },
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
