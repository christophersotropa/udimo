import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createThumbnailCache,
  type ThumbnailFetcher,
} from './assetThumbnails.ts'

// A fetcher that records every call and answers from `answers`.
function fakeFetcher(answers: Record<string, string | null>) {
  const calls: string[][] = []
  const fetcher: ThumbnailFetcher = (ids) => {
    calls.push(ids)
    return Promise.resolve(
      Object.fromEntries(ids.map((id) => [id, answers[id] ?? null])),
    )
  }
  return { calls, fetcher }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('createThumbnailCache', () => {
  it('answers a request and remembers it', async () => {
    const { calls, fetcher } = fakeFetcher({ '1': 'https://cdn/one' })
    const cache = createThumbnailCache(fetcher)

    cache.request('1')
    expect(cache.get('1')).toEqual({ state: 'loading' })
    await vi.runAllTimersAsync()

    expect(cache.get('1')).toEqual({ state: 'ready', url: 'https://cdn/one' })
    cache.request('1') // already known: no second call
    await vi.runAllTimersAsync()
    expect(calls).toHaveLength(1)
  })

  it('shares one call between requests made close together', async () => {
    const { calls, fetcher } = fakeFetcher({ '1': 'a', '2': 'b' })
    const cache = createThumbnailCache(fetcher)

    cache.request('1')
    cache.request('2')
    await vi.runAllTimersAsync()

    expect(calls).toEqual([['1', '2']])
    expect(cache.get('2')).toEqual({ state: 'ready', url: 'b' })
  })

  it('splits more than 100 ids over several calls', async () => {
    const { calls, fetcher } = fakeFetcher({})
    const cache = createThumbnailCache(fetcher)

    for (let i = 0; i < 130; i++) cache.request(String(i))
    await vi.runAllTimersAsync()

    expect(calls.map((ids) => ids.length)).toEqual([100, 30])
  })

  it('marks an asset without a picture as none', async () => {
    const { fetcher } = fakeFetcher({ '9': null })
    const cache = createThumbnailCache(fetcher)

    cache.request('9')
    await vi.runAllTimersAsync()

    expect(cache.get('9')).toEqual({ state: 'none' })
  })

  it('marks everything none when the server is unreachable', async () => {
    const cache = createThumbnailCache(() => Promise.reject(new Error('down')))

    cache.request('1')
    await vi.runAllTimersAsync()

    expect(cache.get('1')).toEqual({ state: 'none' })
  })

  it('tells subscribers when answers arrive', async () => {
    const { fetcher } = fakeFetcher({ '1': 'a' })
    const cache = createThumbnailCache(fetcher)
    const listener = vi.fn()
    const unsubscribe = cache.subscribe(listener)

    cache.request('1')
    await vi.runAllTimersAsync()
    expect(listener).toHaveBeenCalledTimes(1)

    unsubscribe()
    cache.request('2')
    await vi.runAllTimersAsync()
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
