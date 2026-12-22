import type { SupabaseClient } from '@supabase/supabase-js'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { CloudError } from './projects.ts'

// Real pictures for Roblox image IDs (build 81). See
// docs/images-by-asset-id.md for the research behind this.
//
// The browser can't ask Roblox itself (Roblox's thumbnail API doesn't allow
// other websites to read its answers), so the asset-thumbnails Edge
// Function (supabase/functions/) asks for it. Its answer is a picture
// address on Roblox's CDN, which the browser *can* load. The pictures are
// never copied to Udimo.
//
// Plain TypeScript, tested in assetThumbnails.test.ts.

/** What Roblox has for one image ID. */
export type Thumbnail =
  /** The picture, at `url` on Roblox's CDN. */
  | { state: 'ready'; url: string }
  /** Roblox is still making it: asked again in a few seconds. */
  | { state: 'pending' }
  /** Hidden by Roblox's moderation. */
  | { state: 'blocked' }
  /** No image with this ID (or the ID is for something that isn't one). */
  | { state: 'missing' }
  /** The lookup itself failed (offline, or Roblox didn't answer). */
  | { state: 'failed' }

/** The most IDs the function takes at once. */
export const MAX_IDS = 50

/**
 * Turns the function's answer into one Thumbnail per ID asked for. The
 * answer is Roblox's own list, `{ data: [{ targetId, state, imageUrl }] }`.
 * An ID missing from it counts as missing, and only addresses on Roblox's
 * CDN are trusted, since they end up in the page.
 */
export function parseThumbnails(
  body: unknown,
  ids: readonly string[],
): Map<string, Thumbnail> {
  const found = new Map<string, Thumbnail>()
  const items =
    body && typeof body === 'object' && 'data' in body ? body.data : null
  if (Array.isArray(items)) {
    for (const item of items) {
      if (!item || typeof item !== 'object') continue
      found.set(String(item.targetId), readItem(item))
    }
  }
  return new Map(
    ids.map((id) => [id, found.get(id) ?? { state: 'missing' as const }]),
  )
}

function readItem(item: { state?: unknown; imageUrl?: unknown }): Thumbnail {
  switch (item.state) {
    case 'Completed':
      return isRobloxCdn(item.imageUrl)
        ? { state: 'ready', url: item.imageUrl }
        : { state: 'missing' }
    case 'Pending':
      return { state: 'pending' }
    case 'Blocked':
      return { state: 'blocked' }
    default: // "Error" and anything new: Roblox sends a stand-in picture then
      return { state: 'missing' }
  }
}

function isRobloxCdn(url: unknown): url is string {
  if (typeof url !== 'string' || !URL.canParse(url)) return false
  const { protocol, hostname } = new URL(url)
  return protocol === 'https:' && hostname.endsWith('.rbxcdn.com')
}

/** Asks the asset-thumbnails function for up to MAX_IDS pictures. */
export async function fetchThumbnails(
  client: SupabaseClient,
  ids: readonly string[],
): Promise<Map<string, Thumbnail>> {
  const { data, error } = await client.functions.invoke('asset-thumbnails', {
    method: 'POST',
    body: { ids },
  })
  if (!error) return parseThumbnails(data, ids)
  // The function answers { error: "..." } with a readable reason.
  if (error instanceof FunctionsHttpError) {
    const reason = await error.context
      .json()
      .then((body: unknown) =>
        body && typeof body === 'object' && 'error' in body
          ? String(body.error)
          : null,
      )
      .catch(() => null)
    if (reason) throw new CloudError(reason)
  }
  throw new CloudError('Roblox images couldn’t be loaded.')
}

export interface ThumbnailLoader {
  /** What's known for `id` so far; undefined until its answer arrives. */
  get(id: string): Thumbnail | undefined
  /** Looks up any of these that aren't known or on their way already. */
  request(ids: Iterable<string>): void
  /** Calls `listener` whenever an answer arrives. Returns "stop". */
  subscribe(listener: () => void): () => void
  /** Forgets everything (for example after signing out). */
  clear(): void
}

export interface LoaderOptions {
  /** How long to gather IDs before asking, so one canvas is one request. */
  batchDelay?: number
  /** How long to wait before asking again about a pending picture. */
  retryDelay?: number
  /** How many times to ask again before giving up on a pending picture. */
  maxRetries?: number
}

/**
 * Remembers each ID's answer for as long as the page is open, and gathers
 * IDs asked for at about the same time into one request (Roblox allows 50
 * requests a second for the whole of Udimo, so fewer is better).
 */
export function createThumbnailLoader(
  fetch: (ids: string[]) => Promise<Map<string, Thumbnail>>,
  { batchDelay = 50, retryDelay = 4000, maxRetries = 5 }: LoaderOptions = {},
): ThumbnailLoader {
  let known = new Map<string, Thumbnail>()
  let queued = new Set<string>()
  let asking = new Set<string>()
  let retries = new Map<string, number>()
  let timer: ReturnType<typeof setTimeout> | null = null
  // Goes up on clear(), so answers to older requests are thrown away.
  let generation = 0
  const listeners = new Set<() => void>()
  const changed = () => listeners.forEach((listener) => listener())

  function schedule(delay: number) {
    if (timer === null) timer = setTimeout(flush, delay)
  }

  function flush() {
    timer = null
    const ids = [...queued]
    queued = new Set()
    for (let start = 0; start < ids.length; start += MAX_IDS) {
      ask(ids.slice(start, start + MAX_IDS))
    }
  }

  function ask(ids: string[]) {
    const asked = generation
    ids.forEach((id) => asking.add(id))
    fetch(ids)
      .then(
        (answers) => answers,
        // Not asked again by itself: a request that fails would likely fail
        // again straight away. Clearing (signing in again) tries anew.
        () => new Map(ids.map((id) => [id, { state: 'failed' } as const])),
      )
      .then((answers) => {
        if (asked !== generation) return
        let retryLater = false
        for (const id of ids) {
          asking.delete(id)
          const answer = answers.get(id) ?? { state: 'missing' }
          known.set(id, answer)
          if (answer.state !== 'pending') continue
          const tries = retries.get(id) ?? 0
          if (tries >= maxRetries) continue
          retries.set(id, tries + 1)
          known.delete(id) // still shown as nothing, but asked again
          queued.add(id)
          retryLater = true
        }
        if (retryLater) schedule(retryDelay)
        changed()
      })
  }

  return {
    get: (id) => known.get(id),
    request(ids) {
      let added = false
      for (const id of ids) {
        if (known.has(id) || queued.has(id) || asking.has(id)) continue
        queued.add(id)
        added = true
      }
      if (added) schedule(batchDelay)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    clear() {
      generation += 1
      if (timer !== null) clearTimeout(timer)
      timer = null
      known = new Map()
      queued = new Set()
      asking = new Set()
      retries = new Map()
      changed()
    },
  }
}
