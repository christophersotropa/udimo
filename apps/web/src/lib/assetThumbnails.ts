// A small in-memory store of "asset ID -> picture URL" lookups, answered by
// the asset-thumbnails Edge Function (docs/roblox-asset-images.md).
//
// Many image elements can appear at once (opening a project), so lookups are
// batched: the first request starts a short timer, every id asked for in that
// window goes out as one call. Plain TypeScript, no React: the canvas hooks
// into it with subscribe() (see editor/canvas/useAssetImage.ts).

/** What's known about one asset ID's picture. */
export type AssetThumbnail =
  | { state: 'loading' }
  | { state: 'ready'; url: string }
  // No picture: a bad id, a moderated asset, or the lookup failed. Kept for
  // the session (a reload tries again) so a broken id isn't asked over and
  // over on every render.
  | { state: 'none' }

/** Asks the server for the picture URLs of up to 100 ids (null = none). */
export type ThumbnailFetcher = (
  ids: string[],
) => Promise<Record<string, string | null>>

// How long the first request waits to share its ride, and the most ids per
// call (the Edge Function refuses more).
const BATCH_WAIT_MS = 50
const MAX_PER_CALL = 100

export interface ThumbnailCache {
  /** What's known about `id` right now (undefined: never asked). */
  get(id: string): AssetThumbnail | undefined
  /** Starts a lookup for `id`, unless one already happened or is underway. */
  request(id: string): void
  /** Calls `listener` whenever any answer arrives. Returns an unsubscribe. */
  subscribe(listener: () => void): () => void
}

export function createThumbnailCache(
  fetchUrls: ThumbnailFetcher,
  waitMs = BATCH_WAIT_MS,
): ThumbnailCache {
  const entries = new Map<string, AssetThumbnail>()
  const listeners = new Set<() => void>()
  let queue: string[] = []
  let timer: ReturnType<typeof setTimeout> | null = null

  const notify = () => listeners.forEach((listener) => listener())

  async function flush() {
    timer = null
    const batch = queue
    queue = []
    for (let i = 0; i < batch.length; i += MAX_PER_CALL) {
      const ids = batch.slice(i, i + MAX_PER_CALL)
      try {
        const urls = await fetchUrls(ids)
        for (const id of ids) {
          const url = urls[id]
          entries.set(id, url ? { state: 'ready', url } : { state: 'none' })
        }
      } catch {
        // The server couldn't be reached: these ids show no picture.
        for (const id of ids) entries.set(id, { state: 'none' })
      }
      notify()
    }
  }

  return {
    get: (id) => entries.get(id),
    request(id) {
      if (entries.has(id)) return
      entries.set(id, { state: 'loading' })
      queue.push(id)
      timer ??= setTimeout(flush, waitMs)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
