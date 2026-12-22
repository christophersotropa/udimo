import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createThumbnailLoader,
  fetchThumbnails,
  MAX_IDS,
  parseThumbnails,
  type Thumbnail,
} from './assetThumbnails.ts'
import { fakeServer } from './fakeServer.ts'

const CDN = 'https://tr.rbxcdn.com/180DAY-abc/700/700/Image/Png/noFilter'

describe('parseThumbnails', () => {
  it('reads each state Roblox gives', () => {
    const body = {
      data: [
        { targetId: 1, state: 'Completed', imageUrl: CDN },
        { targetId: 2, state: 'Pending', imageUrl: null },
        { targetId: 3, state: 'Blocked', imageUrl: CDN },
        { targetId: 4, state: 'Error', imageUrl: CDN },
      ],
    }
    expect(parseThumbnails(body, ['1', '2', '3', '4'])).toEqual(
      new Map([
        ['1', { state: 'ready', url: CDN }],
        ['2', { state: 'pending' }],
        ['3', { state: 'blocked' }],
        ['4', { state: 'missing' }],
      ]),
    )
  })

  it('counts an ID left out of the answer as missing', () => {
    expect(parseThumbnails({ data: [] }, ['9']).get('9')).toEqual({
      state: 'missing',
    })
    expect(parseThumbnails(null, ['9']).get('9')).toEqual({ state: 'missing' })
  })

  it("only trusts addresses on Roblox's CDN", () => {
    const answer = (imageUrl: string) =>
      parseThumbnails(
        { data: [{ targetId: '1', state: 'Completed', imageUrl }] },
        ['1'],
      ).get('1')
    expect(answer('https://evil.com/a.png')).toEqual({ state: 'missing' })
    expect(answer('http://tr.rbxcdn.com/a.png')).toEqual({ state: 'missing' })
    expect(answer('javascript:alert(1)')).toEqual({ state: 'missing' })
  })
})

describe('fetchThumbnails', () => {
  it('asks the asset-thumbnails function with the IDs', async () => {
    const { client, requests } = fakeServer({
      body: { data: [{ targetId: 5, state: 'Completed', imageUrl: CDN }] },
    })
    const answers = await fetchThumbnails(client, ['5'])
    expect(answers.get('5')).toEqual({ state: 'ready', url: CDN })
    expect(requests[0].method).toBe('POST')
    expect(requests[0].url.pathname).toBe('/functions/v1/asset-thumbnails')
    expect(requests[0].body).toEqual({ ids: ['5'] })
  })

  it("passes on the function's reason when it refuses", async () => {
    const { client } = fakeServer({
      status: 403,
      body: { error: 'Link a Roblox account in Account settings.' },
    })
    await expect(fetchThumbnails(client, ['5'])).rejects.toThrow(
      'Link a Roblox account in Account settings.',
    )
  })
})

describe('createThumbnailLoader', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const ready = { state: 'ready', url: CDN } as const

  it('gathers IDs asked for together into one request', async () => {
    const fetch = vi.fn(
      async (ids: string[]) => new Map(ids.map((id) => [id, ready])),
    )
    const loader = createThumbnailLoader(fetch)
    loader.request(['1'])
    loader.request(['2', '1'])
    await vi.runAllTimersAsync()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith(['1', '2'])
    expect(loader.get('2')).toEqual(ready)
  })

  it('never asks twice for an ID it knows', async () => {
    const fetch = vi.fn(
      async (ids: string[]) => new Map(ids.map((id) => [id, ready])),
    )
    const loader = createThumbnailLoader(fetch)
    loader.request(['1'])
    await vi.runAllTimersAsync()
    loader.request(['1'])
    await vi.runAllTimersAsync()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it(`splits more than ${MAX_IDS} IDs into several requests`, async () => {
    const fetch = vi.fn(
      async (ids: string[]) => new Map(ids.map((id) => [id, ready])),
    )
    const loader = createThumbnailLoader(fetch)
    loader.request(Array.from({ length: MAX_IDS + 1 }, (_, i) => String(i)))
    await vi.runAllTimersAsync()
    expect(fetch.mock.calls.map(([ids]) => ids.length)).toEqual([MAX_IDS, 1])
  })

  it('asks again about a pending picture, a few times at most', async () => {
    const fetch = vi.fn(
      async (ids: string[]) =>
        new Map<string, Thumbnail>(ids.map((id) => [id, { state: 'pending' }])),
    )
    const loader = createThumbnailLoader(fetch, { maxRetries: 2 })
    loader.request(['1'])
    await vi.runAllTimersAsync()
    expect(fetch).toHaveBeenCalledTimes(3) // the first time and 2 more
    expect(loader.get('1')).toEqual({ state: 'pending' })
  })

  it('marks IDs failed when the request fails, and tells listeners', async () => {
    const loader = createThumbnailLoader(async () => {
      throw new Error('offline')
    })
    const listener = vi.fn()
    loader.subscribe(listener)
    loader.request(['1'])
    await vi.runAllTimersAsync()
    expect(loader.get('1')).toEqual({ state: 'failed' })
    expect(listener).toHaveBeenCalled()
  })

  it('throws away answers that arrive after clear()', async () => {
    let answer: (value: Map<string, Thumbnail>) => void = () => {}
    const loader = createThumbnailLoader(
      () => new Promise((resolve) => (answer = resolve)),
    )
    loader.request(['1'])
    await vi.runAllTimersAsync() // the request is on its way
    loader.clear()
    answer(new Map([['1', ready]]))
    await vi.runAllTimersAsync()
    expect(loader.get('1')).toBeUndefined()
  })
})
