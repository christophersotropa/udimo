// Plain TypeScript for accounts: which sign-in buttons to offer, and how to
// turn a Supabase user into the name and picture the editor shows. No React
// and no network here, so it's easy to test (account.test.ts).

/** The sign-in providers Udimo offers, as Supabase names them. */
export type ProviderId = 'custom:roblox' | 'github' | 'google'

export interface ProviderInfo {
  id: ProviderId
  label: string
}

// Roblox first: it's the only one that also unlocks Roblox features (images
// by asset ID, uploading pictures), later in Phase 5.
export const PROVIDERS: readonly ProviderInfo[] = [
  { id: 'custom:roblox', label: 'Roblox' },
  { id: 'github', label: 'GitHub' },
  { id: 'google', label: 'Google' },
]

/**
 * Which providers are turned on in the Supabase project, read from its public
 * settings (`/auth/v1/settings`, a JSON object with `external: { github:
 * true, ... }`). A provider that isn't turned on would send the user to an
 * error page, so the menu shows it as "Not set up yet" instead.
 *
 * Custom providers like Roblox aren't listed there at all (checked in build
 * 80, Dec 2026), so Roblox is offered whenever the settings can be read:
 * Udimo's Supabase project has it set up (docs/supabase-setup.md).
 */
export function enabledProviders(settings: unknown): Set<ProviderId> {
  const on = new Set<ProviderId>()
  if (!isObject(settings) || !isObject(settings.external)) return on
  const external = settings.external
  on.add('custom:roblox')
  if (external.github === true) on.add('github')
  if (external.google === true) on.add('google')
  return on
}

/** What the editor shows for the signed-in person. */
export interface Account {
  id: string
  /** The name to show: a display name, else a username, else "Signed in". */
  name: string
  /** A username or email shown under the name, when it differs. */
  detail: string | null
  avatarUrl: string | null
  /** Which provider they signed in with this time. */
  provider: string | null
  /** The Roblox account linked to this one (or signed in with), if any. */
  roblox: RobloxAccount | null
  /** How many ways this account can sign in (GitHub, Roblox, ...). */
  identityCount: number
}

/** A Roblox account, as its sign-in identity describes it. */
export interface RobloxAccount {
  /** Roblox's user id (`sub`): the one thing about it that never changes. */
  userId: string
  username: string | null
  displayName: string | null
}

/** The parts of a Supabase user this needs (its `User` type has many more). */
export interface UserLike {
  id: string
  email?: string
  user_metadata?: Record<string, unknown>
  app_metadata?: Record<string, unknown>
  /** Each way this account can sign in, with what that provider said. */
  identities?: {
    provider: string
    identity_data?: Record<string, unknown>
  }[]
}

/**
 * Each provider names things differently: GitHub gives `user_name` and
 * `avatar_url`, Google `full_name` and `picture`, Roblox (OpenID Connect)
 * `name`, `preferred_username` and `picture`. Supabase copies them into
 * `user_metadata`, so this picks the first one that's there.
 */
export function describeAccount(user: UserLike): Account {
  const meta = user.user_metadata ?? {}
  const name = firstText(meta.full_name, meta.name, meta.nickname)
  const username = firstText(
    meta.preferred_username,
    meta.user_name,
    meta.username,
  )
  const email = firstText(user.email, meta.email)
  const shown = name ?? username ?? email ?? 'Signed in'
  const detail = [username && `@${username}`, email].find(
    (text): text is string => !!text && text !== shown && text !== `@${shown}`,
  )
  return {
    id: user.id,
    name: shown,
    detail: detail ?? null,
    avatarUrl: firstText(meta.avatar_url, meta.picture),
    provider: firstText(user.app_metadata?.provider),
    roblox: robloxOf(user),
    identityCount: user.identities?.length ?? 0,
  }
}

/** The Roblox identity on this account, if one is linked. */
function robloxOf(user: UserLike): RobloxAccount | null {
  const identity = user.identities?.find(
    (each) => each.provider === ROBLOX_PROVIDER,
  )
  if (!identity) return null
  const data = identity.identity_data ?? {}
  const userId = firstText(data.sub, data.provider_id)
  if (!userId) return null
  return {
    userId,
    username: firstText(data.preferred_username, data.nickname),
    displayName: firstText(data.name, data.full_name),
  }
}

export const ROBLOX_PROVIDER: ProviderId = 'custom:roblox'

/** Whether Roblox features (images by asset ID, uploads) can be used. */
export type RobloxAccess =
  { ok: true; roblox: RobloxAccount } | { ok: false; reason: string }

/**
 * Roblox features need a Roblox account: signed in with one, or linked to
 * a GitHub or Google account in Account settings. When they can't be used,
 * `reason` says why, in a line the editor shows beside the locked feature.
 * `what` names what it unlocks, to end that line ("see this image").
 */
export function robloxAccess(
  account: Account | null,
  what = 'use this',
): RobloxAccess {
  if (!account) return { ok: false, reason: `Sign in with Roblox to ${what}.` }
  if (!account.roblox) {
    return {
      ok: false,
      reason: `Link a Roblox account in Account settings to ${what}.`,
    }
  }
  return { ok: true, roblox: account.roblox }
}

const ERROR_KEYS = ['error', 'error_code', 'error_description']

/**
 * When sign-in fails or is cancelled, Supabase sends the user back with the
 * reason in the address: `?error=access_denied&error_description=...` (or
 * after a `#`). Returns a readable message, or null when there's none.
 */
export function readSignInError(search: string, hash: string): string | null {
  for (const part of [search, hash]) {
    const params = new URLSearchParams(part.replace(/^[?#]/, ''))
    if (!params.has('error') && !params.has('error_description')) continue
    if (params.get('error') === 'access_denied') {
      return 'Sign-in was cancelled.'
    }
    // Linking a Roblox account that another Udimo account already has.
    if (params.get('error_code') === 'identity_already_exists') {
      return 'That account is already linked to another Udimo account.'
    }
    const reason = params.get('error_description') ?? params.get('error')
    return `Couldn't sign in: ${reason}`
  }
  return null
}

/** The same address with the sign-in error removed, everything else kept. */
export function withoutSignInError(href: string): string {
  const url = new URL(href)
  for (const key of ERROR_KEYS) url.searchParams.delete(key)
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''))
  if (ERROR_KEYS.some((key) => hash.has(key))) {
    for (const key of ERROR_KEYS) hash.delete(key)
    url.hash = hash.toString()
  }
  return url.toString()
}

/** The name the landing page's sign-in buttons use for each provider. */
const REQUEST_NAMES: Record<string, ProviderId> = {
  roblox: 'custom:roblox',
  github: 'github',
  google: 'google',
}

/**
 * The landing page's sign-in buttons open the editor with `?signin=github`
 * (or roblox, or google) in the address. Returns which provider was asked
 * for, or null when the address has no such request (or one we don't know).
 */
export function readSignInRequest(search: string): ProviderId | null {
  const name = new URLSearchParams(search).get('signin')
  return name ? (REQUEST_NAMES[name.toLowerCase()] ?? null) : null
}

/** The same address with the sign-in request removed, everything else kept. */
export function withoutSignInRequest(href: string): string {
  const url = new URL(href)
  url.searchParams.delete('signin')
  return url.toString()
}

function firstText(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return null
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
