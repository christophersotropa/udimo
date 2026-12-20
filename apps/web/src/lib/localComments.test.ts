import { describe, expect, it } from 'vitest'
import {
  addLocalComment,
  deleteLocalComment,
  LOCAL_COMMENTS_KEY,
  readLocalComments,
  resolveLocalComment,
  writeLocalComments,
} from './localComments.ts'

const author = { id: 'local', name: null, avatarUrl: null }

function memoryStorage() {
  const items = new Map<string, string>()
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
}

function withThread() {
  let list = addLocalComment([], {
    id: 'a',
    nodeId: 'n1',
    body: ' Bigger ',
    author,
    now: 't1',
  })
  list = addLocalComment(list, {
    id: 'r',
    nodeId: 'ignored',
    body: 'Done',
    parentId: 'a',
    author,
    now: 't2',
  })
  return list
}

describe('addLocalComment', () => {
  it('adds a trimmed comment, and pins a reply to its parent element', () => {
    const list = withThread()
    expect(list[0]).toMatchObject({ id: 'a', body: 'Bigger', nodeId: 'n1' })
    expect(list[1]).toMatchObject({ id: 'r', parentId: 'a', nodeId: 'n1' })
  })

  it('refuses empty text and replies to replies', () => {
    const list = withThread()
    const base = { nodeId: 'n1', author, now: 't3' }
    expect(addLocalComment(list, { ...base, id: 'x', body: '  ' })).toBe(list)
    expect(
      addLocalComment(list, { ...base, id: 'x', body: 'Hi', parentId: 'r' }),
    ).toBe(list)
  })
})

describe('resolveLocalComment and deleteLocalComment', () => {
  it('resolves only a top-level comment', () => {
    const list = withThread()
    expect(resolveLocalComment(list, 'a', true)[0].resolved).toBe(true)
    expect(resolveLocalComment(list, 'r', true)[1].resolved).toBe(false)
  })

  it('deletes a comment with its replies', () => {
    expect(deleteLocalComment(withThread(), 'a')).toEqual([])
  })
})

describe('reading and writing', () => {
  it('round-trips, and removes the entry when empty', () => {
    const storage = memoryStorage()
    writeLocalComments(storage, withThread())
    expect(readLocalComments(storage)).toEqual(withThread())
    writeLocalComments(storage, [])
    expect(storage.items.has(LOCAL_COMMENTS_KEY)).toBe(false)
  })

  it('ignores broken or tampered data', () => {
    const storage = memoryStorage()
    storage.setItem(LOCAL_COMMENTS_KEY, '{not json')
    expect(readLocalComments(storage)).toEqual([])
    storage.setItem(LOCAL_COMMENTS_KEY, JSON.stringify([{ id: 1 }]))
    expect(readLocalComments(storage)).toEqual([])
  })
})
