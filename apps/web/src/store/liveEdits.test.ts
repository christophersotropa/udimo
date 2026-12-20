import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest'
import { CHANGES_EVENT } from '../cloud/edits.ts'
import { createEmptyDocument } from '../model/document.ts'
import type { UiDocument } from '../model/types.ts'
import { createDocumentStore } from './documentStore.ts'
import { createLiveEdits, HELLO_EVENT, type LiveEdits } from './liveEdits.ts'

// A pretend project: a "database" holding the saved copy, and a channel
// that passes each message to every other browser that's online (written
// out and read back, as the network would).
function room({ partSize }: { partSize?: number } = {}) {
  const database = { document: createEmptyDocument(), updatedAt: 't0' }
  let saves = 0
  const browsers: Browser[] = []
  const messages: unknown[] = []
  // While held, messages wait here instead of arriving (to make two
  // edits cross on the way).
  let held: (() => void)[] | null = null

  interface Browser {
    documents: ReturnType<typeof createDocumentStore>
    edits: LiveEdits
    online: boolean
    unsaved: boolean
    caughtUp: Mock<(updatedAt: string, unsaved: boolean) => void>
    doc: () => UiDocument
  }

  /** Opens the project in a new browser (not on the channel yet). */
  function open(id: string): Browser {
    const documents = createDocumentStore()
    documents.getState().loadDocument(database.document)
    const browser: Browser = {
      documents,
      online: true,
      unsaved: false,
      caughtUp: vi.fn(),
      doc: () => documents.getState().document,
      edits: createLiveEdits({
        documents,
        clientId: id,
        everyMs: 100,
        partSize,
        loadSaved: async () => ({ ...database }),
        hasUnsaved: () => browser.unsaved,
        onCaughtUp: (updatedAt, unsaved) =>
          browser.caughtUp(updatedAt, unsaved),
        send: async (event, payload) => {
          if (!browser.online) return false
          if (event === CHANGES_EVENT) messages.push(payload)
          const copy: unknown = JSON.parse(JSON.stringify(payload))
          const deliver = () => {
            for (const other of browsers) {
              if (other === browser || !other.online) continue
              if (event === CHANGES_EVENT) other.edits.receive(copy)
              if (event === HELLO_EVENT) other.edits.sendUnsaved()
            }
          }
          if (held) held.push(deliver)
          else deliver()
          return true
        },
      }),
    }
    browsers.push(browser)
    return browser
  }

  return {
    open,
    messages,
    database,
    /** Saves a browser's design to the "database". */
    save(browser: Browser) {
      database.document = browser.doc()
      database.updatedAt = `t${++saves}`
      browser.edits.saved(browser.doc())
    },
    hold() {
      held = []
    },
    release() {
      const waiting = held ?? []
      held = null
      for (const deliver of waiting) deliver()
    },
  }
}

// Lets promises (a load, a message's receipt) finish.
const settle = () => vi.advanceTimersByTimeAsync(0)

// Two browsers with the project open, both on the channel.
async function twoBrowsers(options?: { partSize?: number }) {
  const project = room(options)
  const a = project.open('a')
  const b = project.open('b')
  a.edits.start()
  b.edits.start()
  await settle()
  return { ...project, a, b }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('live edits', () => {
  it('shows one person’s edit in the other’s document', async () => {
    const { a, b } = await twoBrowsers()
    const id = a.documents.getState().addNode('root', 'Frame', { ZIndex: 4 })
    expect(b.doc().nodes[id].props.ZIndex).toBe(4)
    expect(b.doc()).toEqual(a.doc())
  })

  it('sends edits made in quick succession together', async () => {
    const { a, b, messages } = await twoBrowsers()
    const id = a.documents.getState().addNode('root', 'Frame') // sent now
    a.documents.getState().updateProps(id, { ZIndex: 1 })
    a.documents.getState().updateProps(id, { ZIndex: 2 })
    a.documents.getState().updateProps(id, { ZIndex: 3 })
    expect(messages).toHaveLength(1)
    expect(b.doc().nodes[id].props.ZIndex).toBeUndefined()
    vi.advanceTimersByTime(100)
    expect(messages).toHaveLength(2)
    expect(b.doc().nodes[id].props.ZIndex).toBe(3)
  })

  it('never sends a received change back', async () => {
    const { a, messages } = await twoBrowsers()
    a.documents.getState().addNode('root', 'Frame')
    await vi.advanceTimersByTimeAsync(1000)
    expect(messages).toHaveLength(1) // b applied it and stayed quiet
  })

  it('keeps both edits when two people change different properties', async () => {
    const { a, b } = await twoBrowsers()
    const id = a.documents.getState().addNode('root', 'Frame')
    vi.advanceTimersByTime(100)
    a.documents.getState().updateProps(id, { ZIndex: 7 })
    b.documents.getState().renameNode(id, 'Window')
    vi.advanceTimersByTime(100)
    expect(a.doc().nodes[id]).toMatchObject({ name: 'Window' })
    expect(a.doc().nodes[id].props.ZIndex).toBe(7)
    expect(b.doc()).toEqual(a.doc())
  })

  it('sends your waiting edits before applying someone else’s', async () => {
    const { a, b } = await twoBrowsers()
    const first = a.documents.getState().addNode('root', 'Frame') // sent now
    a.documents.getState().updateProps(first, { ZIndex: 9 }) // waiting
    b.documents.getState().addNode('root', 'TextLabel') // arrives at a
    expect(b.doc().nodes[first].props.ZIndex).toBe(9)
    expect(b.doc()).toEqual(a.doc())
  })

  it('is not an undo step for the person receiving it', async () => {
    const { a, b } = await twoBrowsers()
    a.documents.getState().addNode('root', 'Frame')
    expect(b.documents.getState().past).toHaveLength(0)
    expect(b.documents.getState().remoteDocument).toBe(b.doc())
  })

  it('carries an undo to the others', async () => {
    const { a, b } = await twoBrowsers()
    const id = a.documents.getState().addNode('root', 'Frame')
    vi.advanceTimersByTime(100)
    a.documents.getState().undo()
    expect(b.doc().nodes[id]).toBeUndefined()
  })

  it('drops the selection of an element someone else deleted', async () => {
    const { a, b } = await twoBrowsers()
    const id = a.documents.getState().addNode('root', 'Frame')
    b.documents.getState().select(id)
    vi.advanceTimersByTime(100)
    a.documents.getState().deleteNode(id)
    expect(b.documents.getState().selection).toEqual([])
  })

  it('sends a change too big for one message in parts', async () => {
    const { a, b, messages } = await twoBrowsers({ partSize: 50 })
    const id = a.documents.getState().addNode('root', 'TextLabel')
    vi.advanceTimersByTime(100)
    messages.length = 0
    a.documents.getState().updateProps(id, { Text: 'word '.repeat(60) })
    expect(messages.length).toBeGreaterThan(1)
    expect(b.doc().nodes[id].props.Text).toBe('word '.repeat(60))
  })

  it('ignores changes that would break the document', async () => {
    const { a, b } = await twoBrowsers()
    const id = a.documents.getState().addNode('root', 'Frame')
    const before = b.doc()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const changes = [{ path: ['nodes', id, 'props', 'Size'], value: 'huge' }]
    const text = JSON.stringify({ stamp: [99, 'x'], changes })
    b.edits.receive({ batch: 'x', index: 0, count: 1, text })
    expect(b.doc()).toBe(before)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('does nothing once the channel is left', async () => {
    const { a, b, messages } = await twoBrowsers()
    a.edits.stop()
    a.documents.getState().addNode('root', 'Frame')
    await vi.advanceTimersByTimeAsync(1000)
    expect(messages).toHaveLength(0)
    expect(b.doc().nodes.root.children).toHaveLength(0)
  })
})

describe('the same property changed by two people at once', () => {
  it('ends up the same in both browsers', async () => {
    const { a, b, hold, release } = await twoBrowsers()
    const id = a.documents.getState().addNode('root', 'Frame')
    vi.advanceTimersByTime(100)
    hold() // both edits are made before either arrives
    a.documents.getState().updateProps(id, { ZIndex: 1 })
    b.documents.getState().updateProps(id, { ZIndex: 2 })
    release()
    expect(a.doc().nodes[id].props.ZIndex).toBe(2) // "b" breaks the draw
    expect(b.doc()).toEqual(a.doc())
  })

  it('lets a later edit win over an earlier one', async () => {
    const { a, b } = await twoBrowsers()
    const id = a.documents.getState().addNode('root', 'Frame')
    vi.advanceTimersByTime(100)
    b.documents.getState().updateProps(id, { ZIndex: 2 })
    vi.advanceTimersByTime(100)
    a.documents.getState().updateProps(id, { ZIndex: 1 }) // after seeing b's
    expect(b.doc().nodes[id].props.ZIndex).toBe(1)
    expect(b.doc()).toEqual(a.doc())
  })
})

describe('catching up', () => {
  it('after a dropped connection: their edits arrive, yours are kept and sent', async () => {
    const { a, b, save } = await twoBrowsers()
    const frame = a.documents.getState().addNode('root', 'Frame')
    save(a)
    vi.advanceTimersByTime(100)

    b.online = false
    b.edits.pause()
    a.documents.getState().renameNode(frame, 'Theirs') // b misses this
    save(a)
    b.documents.getState().updateProps(frame, { ZIndex: 3 }) // offline edit

    b.online = true
    b.edits.start()
    await settle()
    expect(b.doc().nodes[frame].name).toBe('Theirs')
    expect(b.doc().nodes[frame].props.ZIndex).toBe(3)
    expect(a.doc()).toEqual(b.doc())
    // The saved project's time, and that edits of b's still need saving.
    expect(b.caughtUp).toHaveBeenLastCalledWith('t2', true)
  })

  it('keeps your undo history, still only undoing your edits', async () => {
    const { a, b, save } = await twoBrowsers()
    const frame = a.documents.getState().addNode('root', 'Frame')
    save(a)
    vi.advanceTimersByTime(100)
    b.documents.getState().updateProps(frame, { ZIndex: 3 })
    save(b)
    b.online = false
    b.edits.pause()
    a.documents.getState().renameNode(frame, 'Theirs')
    save(a)
    b.online = true
    b.edits.start()
    await settle()
    b.documents.getState().undo()
    expect(b.doc().nodes[frame].props.ZIndex).toBeUndefined()
    expect(b.doc().nodes[frame].name).toBe('Theirs')
  })

  it('someone joining gets edits that are not saved yet', async () => {
    const { a, open } = await twoBrowsers()
    const frame = a.documents.getState().addNode('root', 'Frame') // unsaved
    vi.advanceTimersByTime(100)
    const c = open('c') // loads the saved project: no frame in it
    expect(c.doc().nodes[frame]).toBeUndefined()
    c.edits.start() // says hello: a sends its unsaved edits again
    await settle()
    expect(c.doc()).toEqual(a.doc())
    expect(c.caughtUp).toHaveBeenLastCalledWith('t0', false)
  })

  it('applies what arrives while the saved project is loading', async () => {
    const { a, open } = await twoBrowsers()
    const c = open('c')
    c.edits.start() // loading...
    const frame = a.documents.getState().addNode('root', 'Frame')
    expect(c.doc().nodes[frame]).toBeUndefined() // kept for after
    await settle()
    expect(c.doc()).toEqual(a.doc())
  })

  it('sends an edit again when the server never received it', async () => {
    const { a, b } = await twoBrowsers()
    a.online = false // the connection is dead, but nobody knows yet
    const frame = a.documents.getState().addNode('root', 'Frame')
    expect(b.doc().nodes[frame]).toBeUndefined()
    a.online = true
    await settle() // the receipt never came: a catches up and sends again
    await settle()
    expect(a.doc().nodes[frame]).toBeDefined()
    expect(b.doc()).toEqual(a.doc())
  })

  it('leaves a design with unsaved edits from an earlier visit alone', async () => {
    const project = room()
    const a = project.open('a')
    a.edits.start()
    await settle()
    a.documents.getState().addNode('root', 'Frame')
    project.save(a)

    const b = project.open('b')
    // b's design is an older local copy with edits of its own.
    b.documents.getState().loadDocument(createEmptyDocument())
    const mine = b.documents.getState().addNode('root', 'TextLabel')
    b.unsaved = true
    b.edits.start()
    await settle()
    expect(b.doc().nodes[mine]).toBeDefined()
    expect(b.caughtUp).not.toHaveBeenCalled()
  })
})
