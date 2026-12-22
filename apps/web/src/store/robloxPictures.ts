import { useEffect, useSyncExternalStore } from 'react'
import { robloxAccess } from '../auth/account.ts'
import {
  createThumbnailLoader,
  fetchThumbnails,
  type Thumbnail,
} from '../cloud/assetThumbnails.ts'
import { supabase } from '../lib/supabase.ts'
import { useAuthStore } from './authStore.ts'

// The real pictures for Roblox image IDs, for the canvas (build 81).
// Needs a linked Roblox account (robloxAccess); without one, images keep
// their placeholder and the Properties panel says why.

const loader = supabase
  ? createThumbnailLoader((ids) => fetchThumbnails(supabase!, ids))
  : null

// Another account, or a Roblox account linked or unlinked: start afresh,
// so nothing looked up for one account is shown to another.
useAuthStore.subscribe((now, before) => {
  if (
    now.account?.id !== before.account?.id ||
    now.account?.roblox?.userId !== before.account?.roblox?.userId
  ) {
    loader?.clear()
  }
})

const noLoader = () => () => {}

/**
 * The picture for Roblox image `id` (from assetIdOf), once it has arrived:
 * undefined while it's on its way, or when there's no id or no access.
 */
export function useRobloxPicture(id: string | null): Thumbnail | undefined {
  const allowed = useAuthStore((state) => robloxAccess(state.account).ok)
  const thumbnail = useSyncExternalStore(loader?.subscribe ?? noLoader, () =>
    id && loader ? loader.get(id) : undefined,
  )
  const known = thumbnail !== undefined
  // Asked again when it becomes unknown (after clear(), say). The loader
  // skips IDs it already has or is asking about.
  useEffect(() => {
    if (allowed && id && !known) loader?.request([id])
  }, [allowed, id, known])
  return allowed ? thumbnail : undefined
}
