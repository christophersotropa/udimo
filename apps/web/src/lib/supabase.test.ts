import { describe, expect, it } from 'vitest'
import { readSupabaseConfig } from './supabase'

describe('readSupabaseConfig', () => {
  it('reads the URL and publishable key', () => {
    expect(
      readSupabaseConfig({
        VITE_SUPABASE_URL: 'https://example.supabase.co',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      }),
    ).toEqual({
      url: 'https://example.supabase.co',
      publishableKey: 'sb_publishable_test',
    })
  })

  it('trims stray spaces from a pasted value', () => {
    expect(
      readSupabaseConfig({
        VITE_SUPABASE_URL: ' https://example.supabase.co ',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test\n',
      }),
    ).toEqual({
      url: 'https://example.supabase.co',
      publishableKey: 'sb_publishable_test',
    })
  })

  it('returns null when nothing is set, so the editor runs local only', () => {
    expect(readSupabaseConfig({})).toBeNull()
  })

  it('returns null when one value is missing or blank', () => {
    expect(
      readSupabaseConfig({ VITE_SUPABASE_URL: 'https://example.supabase.co' }),
    ).toBeNull()
    expect(
      readSupabaseConfig({
        VITE_SUPABASE_URL: '',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      }),
    ).toBeNull()
  })
})
