import { useEffect, useState, useSyncExternalStore } from 'react'
import { assetThumbnails } from '../../cloud/assetThumbnails.ts'
import { assetIdFrom, toContentUri } from '../../lib/assets.ts'

// Finds the real picture for an element's Image property (an asset ID), so
// the canvas can show it: the thumbnail cache (cloud/assetThumbnails.ts)
// turns the ID into a CDN URL, then the picture is loaded once here to learn
// its size in pixels, which Tile and Slice drawing need (imageStyle.ts).
// Returns null until both steps are done, or when there's no picture to show
// (not an asset ID, no Supabase project, bad or moderated asset).

export interface AssetImage {
  url: string
  width: number
  height: number
}

// Pixel sizes of pictures already loaded, by URL.
const sizes = new Map<string, { width: number; height: number }>()

const subscribeToNothing = () => () => {}

export function useAssetImage(image: string): AssetImage | null {
  const cache = assetThumbnails
  const id = assetIdFrom(toContentUri(image))

  // Re-renders whenever the cache learns something new.
  const entry = useSyncExternalStore(
    cache ? cache.subscribe : subscribeToNothing,
    () => (cache && id ? cache.get(id) : undefined),
  )
  useEffect(() => {
    if (cache && id) cache.request(id)
  }, [cache, id])

  // With the URL known, load the picture once to measure it. The browser
  // keeps the download; drawing it later is instant.
  const url = entry?.state === 'ready' ? entry.url : null
  const [, setMeasured] = useState(0)
  useEffect(() => {
    if (!url || sizes.has(url)) return
    let current = true // false once this element moved on to another picture
    const picture = new Image()
    picture.onload = () => {
      sizes.set(url, {
        width: picture.naturalWidth,
        height: picture.naturalHeight,
      })
      if (current) setMeasured((count) => count + 1)
    }
    picture.src = url
    return () => {
      current = false
    }
  }, [url])

  if (!url) return null
  const size = sizes.get(url)
  return size ? { url, ...size } : null
}
