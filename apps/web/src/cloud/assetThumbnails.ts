import type { SupabaseClient } from '@supabase/supabase-js'
import {
  createThumbnailCache,
  type ThumbnailCache,
  type ThumbnailFetcher,
} from '../lib/assetThumbnails.ts'
import { supabase } from '../lib/supabase.ts'

// The editor's one thumbnail cache (lib/assetThumbnails.ts), answered by the
// asset-thumbnails Edge Function. Without a Supabase project configured
// there's no server to ask, so the cache is null and image elements keep
// their placeholder icon.

/** A fetcher that asks the asset-thumbnails Edge Function. */
export function functionFetcher(client: SupabaseClient): ThumbnailFetcher {
  return async (ids) => {
    const { data, error } = await client.functions.invoke<{
      urls: Record<string, string | null>
    }>('asset-thumbnails', { body: { ids } })
    if (error || !data?.urls) {
      throw error ?? new Error('No urls in the answer.')
    }
    return data.urls
  }
}

export const assetThumbnails: ThumbnailCache | null = supabase
  ? createThumbnailCache(functionFetcher(supabase))
  : null
