import { create } from 'zustand'
import {
  type Account,
  describeAccount,
  enabledProviders,
  type ProviderId,
  PROVIDERS,
  readSignInError,
  readSignInRequest,
  ROBLOX_PROVIDER,
  withoutSignInError,
  withoutSignInRequest,
} from '../auth/account.ts'
import { supabase, supabaseConfig } from '../lib/supabase.ts'

// Who's signed in, for the account button in the top bar.
//
// - unavailable: this copy of Udimo has no Supabase project (no .env.local),
//   so there's no account button at all and the editor is local only.
// - loading: checking for a saved session, for a moment after the page opens.
// - signedOut / signedIn: as it says.
export type AuthStatus = 'unavailable' | 'loading' | 'signedOut' | 'signedIn'

interface AuthState {
  status: AuthStatus
  account: Account | null
  /** Providers turned on in Supabase; null until their settings arrive. */
  providers: Set<ProviderId> | null
  /** Why the last sign-in failed, shown in the account menu. */
  error: string | null
  signIn: (provider: ProviderId) => Promise<void>
  signOut: () => Promise<void>
  /** Adds a Roblox account to the signed-in one (Account settings). */
  linkRoblox: () => Promise<void>
  /** Takes the linked Roblox account off again. */
  unlinkRoblox: () => Promise<void>
  clearError: () => void
}

export const useAuthStore = create<AuthState>()((set) => ({
  status: supabase ? 'loading' : 'unavailable',
  account: null,
  providers: null,
  error: null,

  // Leaves Udimo for the provider's sign-in page; it comes back to this same
  // address. Your work is safe: autosave writes it to this browser as the
  // page closes (store/autosave.ts).
  async signIn(provider) {
    if (!supabase) return
    set({ error: null })
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: window.location.origin + window.location.pathname,
      },
    })
    if (error) set({ error: `Couldn't start signing in: ${error.message}` })
  },

  // Signs out of this browser only ("local"). Supabase's default, "global",
  // signs out every device, and keeps you signed in here if its request to
  // the server fails. "local" removes the session here first, then asks
  // the server to cancel it, so signing out never depends on the network.
  async signOut() {
    if (!supabase) return
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) set({ error: `Couldn't sign out: ${error.message}` })
    } catch (thrown) {
      set({ error: `Couldn't sign out: ${String(thrown)}` })
    }
  },

  // Linking works like signing in: Udimo is left for Roblox's page, which
  // comes back here with the Roblox account added to the signed-in one
  // (Supabase's "manual linking", turned on in its dashboard). If that
  // Roblox account already belongs to another Udimo account, Supabase
  // refuses and the reason comes back in the address (readSignInError).
  async linkRoblox() {
    if (!supabase) return
    set({ error: null })
    const { error } = await supabase.auth.linkIdentity({
      provider: ROBLOX_PROVIDER,
      // The same address shape as signing in, which the redirect allow
      // list in Supabase already accepts.
      options: {
        redirectTo: window.location.origin + window.location.pathname,
      },
    })
    if (error) set({ error: `Couldn't link Roblox: ${error.message}` })
  },

  // An account must keep at least one way to sign in, so this is only
  // offered when there's another (Account settings checks identityCount).
  async unlinkRoblox() {
    if (!supabase) return
    const client = supabase
    set({ error: null })
    const { data, error } = await client.auth.getUserIdentities()
    const identity = data?.identities.find(
      (each) => each.provider === ROBLOX_PROVIDER,
    )
    if (error || !identity) {
      set({
        error: `Couldn't unlink Roblox: ${error?.message ?? 'not linked'}`,
      })
      return
    }
    const unlinked = await client.auth.unlinkIdentity(identity)
    if (unlinked.error) {
      set({ error: `Couldn't unlink Roblox: ${unlinked.error.message}` })
      return
    }
    // A fresh session carries the account without its Roblox identity;
    // onAuthStateChange (startAuth) passes it on.
    await client.auth.refreshSession()
  },

  clearError: () => set({ error: null }),
}))

/**
 * Starts listening for sign-ins and sign-outs. Called once, from main.tsx.
 * Supabase finishes a sign-in itself when the page opens with `?code=` in the
 * address (detectSessionInUrl), then reports the session here.
 */
export function startAuth() {
  if (!supabase || !supabaseConfig) return

  // Came back from a failed or cancelled sign-in? Show why, and tidy the
  // address so a reload doesn't show it again.
  const error = readSignInError(window.location.search, window.location.hash)
  if (error) {
    useAuthStore.setState({ error })
    window.history.replaceState(
      window.history.state,
      '',
      withoutSignInError(window.location.href),
    )
  }

  // Arrived from one of the landing page's sign-in buttons? Remember which,
  // and tidy the address so a reload doesn't start signing in again.
  const requested = readSignInRequest(window.location.search)
  if (requested) {
    window.history.replaceState(
      window.history.state,
      '',
      withoutSignInRequest(window.location.href),
    )
  }

  // Fires once straight away (the saved session, or none), then on every
  // sign-in, sign-out and session renewal. Only plain state updates in here:
  // Supabase warns that awaiting its own calls inside this can lock it up.
  supabase.auth.onAuthStateChange((_event, session) => {
    useAuthStore.setState(
      session
        ? { status: 'signedIn', account: describeAccount(session.user) }
        : { status: 'signedOut', account: null },
    )
  })

  // Which sign-in buttons work. The settings are public, read with the same
  // publishable key the browser already has.
  fetch(`${supabaseConfig.url}/auth/v1/settings`, {
    headers: { apikey: supabaseConfig.publishableKey },
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((settings) =>
      useAuthStore.setState({ providers: enabledProviders(settings) }),
    )
    .catch(() => useAuthStore.setState({ providers: new Set() }))
    .then(() => {
      if (requested) startRequestedSignIn(requested)
    })
}

/**
 * Carries out a sign-in asked for by the landing page, once we know whether
 * you're already signed in (then there's nothing to do) and whether that
 * provider is turned on (if not, the account button says so).
 */
function startRequestedSignIn(provider: ProviderId) {
  whenAuthKnown(() => {
    const { status, providers, signIn } = useAuthStore.getState()
    if (status !== 'signedOut') return
    if (providers?.has(provider)) {
      void signIn(provider)
      return
    }
    const label = PROVIDERS.find((info) => info.id === provider)?.label
    useAuthStore.setState({
      error: `${label} sign-in isn't available yet. Try another way to sign in.`,
    })
  })
}

/**
 * Runs `then` once we know whether someone is signed in: straight away if
 * we already do, or as soon as the saved session has been read.
 */
export function whenAuthKnown(then: () => void) {
  if (useAuthStore.getState().status !== 'loading') {
    then()
    return
  }
  const stop = useAuthStore.subscribe((state) => {
    if (state.status === 'loading') return
    stop()
    then()
  })
}
