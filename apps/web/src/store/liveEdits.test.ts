import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHANGES_EVENT } from '../cloud/edits.ts'
import { createDocumentStore } from './documentStore.ts'
import { createLiveEdits, type LiveEdits } from './liveEdits.ts'

// Two pretend browsers on one channel: what one sends, the other receives
// (written out and read back, as the network would).
function twoBrowsers(partSize?: number) {
  const messages: unknown[] = []
  const make = (other: () => LiveEdits) => {
    const documents = createDocumentStore()
    const edits = createLiveEdits({
      documents,
      partSize,
      everyMs: 100,
      send: (event, payload) => {
        expect(event).toBe(CHANGES_EVENT)
        messages.push(payload)
        other().receive(JSON.parse(JSON.stringify(payload)))
      },
    })
    return { documents, edits, doc: () => documents.getState().document }
  }
  const a = make(() => b.edits)
  const b: ReturnType<typeof make> = make(() => a.edits)
  b.documents.getState().loadDocument(a.doc()) // both open the same project
  a.edits.start()
  b.edits.start()
  return { a, b, messages }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('live edits', () => {
  it('shows one person’s edit in the other’s document', () => {
    const { a, b } = twoBrowsers()
    const id = a.documents.getState().addNode('root', 'Frame', { ZIndex: 4 })
    expect(b.doc().nodes[id].props.ZIndex).toBe(4)
    expect(b.doc()).toEqual(a.doc())
  })

  it('sends edits made in quick succession together', () => {
    const { a, b, messages } = twoBrowsers()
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

  it('never sends a received change back', () => {
    const { a, messages } = twoBrowsers()
    a.documents.getState().addNode('root', 'Frame')
    vi.advanceTimersByTime(1000)
    expect(messages).toHaveLength(1) // b applied it and stayed quiet
  })

  it('keeps both edits when two people change different properties', () => {
    const { a, b } = twoBrowsers()
    const id = a.documents.getState().addNode('root', 'Frame')
    vi.advanceTimersByTime(100)
    a.documents.getState().updateProps(id, { ZIndex: 7 })
    b.documents.getState().renameNode(id, 'Window')
    vi.advanceTimersByTime(100)
    expect(a.doc().nodes[id]).toMatchObject({ name: 'Window' })
    expect(a.doc().nodes[id].props.ZIndex).toBe(7)
    expect(b.doc()).toEqual(a.doc())
  })

  it('sends your waiting edits before applying someone else’s', () => {
    const { a, b } = twoBrowsers()
    const first = a.documents.getState().addNode('root', 'Frame') // sent now
    a.documents.getState().updateProps(first, { ZIndex: 9 }) // waiting
    b.documents.getState().addNode('root', 'TextLabel') // arrives at a
    expect(b.doc().nodes[first].props.ZIndex).toBe(9)
    expect(b.doc()).toEqual(a.doc())
  })

  it('is not an undo step for the person receiving it', () => {
    const { a, b } = twoBrowsers()
    a.documents.getState().addNode('root', 'Frame')
    expect(b.documents.getState().past).toHaveLength(0)
    expect(b.documents.getState().remoteDocument).toBe(b.doc())
  })

  it('carries an undo to the others', () => {
    const { a, b } = twoBrowsers()
    const id = a.documents.getState().addNode('root', 'Frame')
    vi.advanceTimersByTime(100)
    a.documents.getState().undo()
    expect(b.doc().nodes[id]).toBeUndefined()
  })

  it('drops the selection of an element someone else deleted', () => {
    const { a, b } = twoBrowsers()
    const id = a.documents.getState().addNode('root', 'Frame')
    b.documents.getState().select(id)
    vi.advanceTimersByTime(100)
    a.documents.getState().deleteNode(id)
    expect(b.documents.getState().selection).toEqual([])
  })

  it('sends a change too big for one message in parts', () => {
    const { a, b, messages } = twoBrowsers(50)
    const id = a.documents.getState().addNode('root', 'TextLabel')
    vi.advanceTimersByTime(100)
    messages.length = 0
    a.documents.getState().updateProps(id, { Text: 'word '.repeat(60) })
    expect(messages.length).toBeGreaterThan(1)
    expect(b.doc().nodes[id].props.Text).toBe('word '.repeat(60))
  })

  it('ignores changes that would break the document', () => {
    const { a, b } = twoBrowsers()
    const id = a.documents.getState().addNode('root', 'Frame')
    const before = b.doc()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const bad = [{ path: ['nodes', id, 'props', 'Size'], value: 'huge' }]
    b.edits.receive({
      batch: 'x',
      index: 0,
      count: 1,
      text: JSON.stringify(bad),
    })
    expect(b.doc()).toBe(before)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('does nothing once the channel is left', () => {
    const { a, b, messages } = twoBrowsers()
    a.edits.stop()
    a.documents.getState().addNode('root', 'Frame')
    vi.advanceTimersByTime(1000)
    expect(messages).toHaveLength(0)
    expect(b.doc().nodes.root.children).toHaveLength(0)
  })
})
