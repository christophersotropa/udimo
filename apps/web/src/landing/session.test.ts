import { describe, expect, it } from 'vitest'
import { hasSavedSession } from './session.ts'

const storageWith = (...keys: string[]) => ({
  length: keys.length,
  key: (index: number) => keys[index] ?? null,
})

describe('hasSavedSession', () => {
  it('is false with no storage, or nothing saved', () => {
    expect(hasSavedSession(null)).toBe(false)
    expect(hasSavedSession(storageWith())).toBe(false)
  })
  it('is false for Udimo’s own keys and Supabase’s other ones', () => {
    expect(
      hasSavedSession(
        storageWith(
          'udimo:autosave',
          'udimo:cloud-link',
          'sb-abcd-auth-token-code-verifier',
        ),
      ),
    ).toBe(false)
  })
  it('is true when Supabase has saved a session', () => {
    expect(
      hasSavedSession(storageWith('udimo:autosave', 'sb-abcd-auth-token')),
    ).toBe(true)
  })
})
