import { create } from 'zustand'
import {
  joinProject,
  readInviteToken,
  withoutInviteToken,
} from '../cloud/members.ts'
import { CloudError } from '../cloud/projects.ts'
import { confirmReplace } from '../editor/panels/confirmReplace.ts'
import { supabase } from '../lib/supabase.ts'
import { useAuthStore, whenAuthKnown } from '../store/authStore.ts'
import { getBrowserStorage, loadAutosave } from '../store/autosave.ts'
import { cloud } from '../store/cloud.ts'

// Opening an invite link (/edit?invite=<token>): you join that project as
// an editor and it opens. Joining needs an account, so a signed-out visitor
// is asked to sign in first (editor/cloud/InviteDialog.tsx).
//
// Signing in leaves the site and comes back to /edit without the rest of
// the address, so the token waits in sessionStorage meanwhile. That's
// storage kept for this one tab only, and cleared when the tab closes.

/** Where the token waits while you sign in. */
export const PENDING_INVITE_KEY = 'udimo:pending-invite'

/** How opening an invite is going; null when there's none. */
export type InviteState =
  | { status: 'signIn' } // waiting for you to sign in
  | { status: 'joining' }
  | { status: 'failed'; error: string }

export const useInvite = create<{ invite: InviteState | null }>()(() => ({
  invite: null,
}))

function sessionStore(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null // blocked by the browser's settings
  }
}

/**
 * Picks up an invite from the address (or one left waiting by a sign-in),
 * tidies the address, and joins. Called from main.tsx once this device's
 * design has loaded.
 */
export function openInviteFromAddress() {
  const session = sessionStore()
  const fromAddress = readInviteToken(window.location.search)
  if (fromAddress) {
    // A reload shouldn't join again, and the token shouldn't sit in the
    // address bar (or the browser's history) longer than it has to.
    window.history.replaceState(
      window.history.state,
      '',
      withoutInviteToken(window.location.href),
    )
    try {
      session?.setItem(PENDING_INVITE_KEY, fromAddress)
    } catch {
      // No storage: joining still works if you're already signed in.
    }
  }
  // Read back through the same check as the address: only a real token.
  const waiting = session?.getItem(PENDING_INVITE_KEY)
  const token = fromAddress ?? readInviteToken(`?invite=${waiting ?? ''}`)
  if (!token) return

  whenAuthKnown(() => {
    if (useAuthStore.getState().status === 'signedIn') void join(token)
    else useInvite.setState({ invite: { status: 'signIn' } })
  })
}

/** Closes the invite dialog and forgets the waiting token. */
export function dismissInvite() {
  sessionStore()?.removeItem(PENDING_INVITE_KEY)
  useInvite.setState({ invite: null })
}

async function join(token: string) {
  sessionStore()?.removeItem(PENDING_INVITE_KEY)
  if (!supabase || !cloud) return
  useInvite.setState({ invite: { status: 'joining' } })
  try {
    const projectId = await joinProject(supabase, token)
    // Already open here (you followed your own link, or joined before).
    if (cloud.state.getState().link?.projectId !== projectId) {
      // Opening it replaces the design in this browser, so ask first if
      // there's work here. (On a first visit there's only the starter
      // layout, which was never saved: nothing to ask about.) Saying no
      // still leaves you joined: the project is on your dashboard.
      const storage = getBrowserStorage()
      const hasWork = !!storage && loadAutosave(storage) !== null
      if (hasWork && !(await confirmReplace())) {
        useInvite.setState({ invite: null })
        return
      }
      await cloud.open(projectId)
    }
    useInvite.setState({ invite: null })
  } catch (thrown) {
    useInvite.setState({
      invite: {
        status: 'failed',
        error:
          thrown instanceof CloudError
            ? thrown.message
            : 'Couldn’t join this project. Check your connection.',
      },
    })
  }
}
