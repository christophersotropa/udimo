import { create } from 'zustand'
import { joinPresence, type Person } from '../cloud/presence.ts'
import { supabase } from '../lib/supabase.ts'
import { useAuthStore } from './authStore.ts'
import { cloud } from './cloud.ts'
import { useShareView } from './shareView.ts'

// Who has the open project open, for the top bar (editor/topbar/People.tsx).
// The list comes from the project's live channel (cloud/presence.ts); this
// file decides when to be on a channel, and which one.

export const usePresence = create<{ people: Person[] }>()(() => ({
  people: [],
}))

/**
 * Which project's channel to be on, if any: the open design must be a
 * cloud project, opened by the account that's signed in now, and not
 * hidden behind a shared link being viewed.
 */
export function presenceTarget(
  link: { projectId: string; userId: string } | null,
  accountId: string | null,
  viewingShared: boolean,
): string | null {
  if (!link || !accountId || viewingShared) return null
  return link.userId === accountId ? link.projectId : null
}

/**
 * Starts keeping the list up to date. Called once, from main.tsx. It
 * re-checks whenever the open project, the sign-in or a shared link
 * changes, leaving the old channel before joining the new one.
 */
export function startPresence() {
  const client = supabase
  if (!client || !cloud) return
  const sync = cloud

  let joined: string | null = null
  let leave: (() => void) | null = null

  const check = () => {
    const account = useAuthStore.getState().account
    const target = presenceTarget(
      sync.state.getState().link,
      account?.id ?? null,
      useShareView.getState().view !== null,
    )
    if (target === joined) return
    leave?.()
    leave = null
    joined = target
    usePresence.setState({ people: [] })
    if (!target || !account) return
    leave = joinPresence(
      client,
      target,
      { userId: account.id, name: account.name, avatarUrl: account.avatarUrl },
      (people) => {
        // A late answer from a channel that's been left is ignored.
        if (joined === target) usePresence.setState({ people })
      },
    )
  }

  sync.state.subscribe(check)
  useAuthStore.subscribe(check)
  useShareView.subscribe(check)
  check()
}
