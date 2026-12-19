import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * The connection to Supabase (accounts, database, file storage).
 *
 * Signing in is optional, so Udimo must also run with no Supabase project at
 * all: a fork, CI, or a fresh clone without a `.env.local` file. In that case
 * `supabase` is `null` and the editor works as it always has (local only).
 *
 * Only the *publishable* key is read here. It is safe in the browser because
 * Row Level Security rules in the database decide what each user can touch.
 * The secret key must never be given a `VITE_` name: Vite copies every
 * `VITE_` variable into the public JavaScript bundle.
 */

export interface SupabaseConfig {
  url: string
  publishableKey: string
}

/** Reads the two settings, or returns null if either is missing or blank. */
export function readSupabaseConfig(
  env: Record<string, unknown>,
): SupabaseConfig | null {
  const url = env.VITE_SUPABASE_URL
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (typeof url !== 'string' || typeof publishableKey !== 'string') return null
  if (url.trim() === '' || publishableKey.trim() === '') return null
  return { url: url.trim(), publishableKey: publishableKey.trim() }
}

/** This copy's settings, or null when it runs without accounts. */
export const supabaseConfig = readSupabaseConfig(import.meta.env)
const config = supabaseConfig

export const supabase: SupabaseClient | null = config
  ? createClient(config.url, config.publishableKey, {
      auth: {
        // PKCE: the safer sign-in flow for apps that run in the browser.
        flowType: 'pkce',
        // Keep the user signed in across reloads, and renew their session.
        persistSession: true,
        autoRefreshToken: true,
        // After "Sign in with ...", finish signing in from the returned URL.
        detectSessionInUrl: true,
      },
    })
  : null

/** True when this copy of Udimo has a Supabase project to sign in to. */
export const accountsAvailable = supabase !== null
