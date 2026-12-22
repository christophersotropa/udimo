import { describe, expect, it } from 'vitest'
import {
  describeAccount,
  enabledProviders,
  robloxAccess,
  readSignInError,
  readSignInRequest,
  withoutSignInError,
  withoutSignInRequest,
} from './account'

describe('enabledProviders', () => {
  it('reads which providers are turned on', () => {
    const on = enabledProviders({
      external: { github: true, google: false, email: true },
    })
    expect([...on]).toEqual(['custom:roblox', 'github'])
  })

  it('always offers Roblox, which Supabase never lists', () => {
    expect(enabledProviders({ external: {} }).has('custom:roblox')).toBe(true)
  })

  it('gives none for anything unexpected', () => {
    expect(enabledProviders(null).size).toBe(0)
    expect(enabledProviders({ external: 'nope' }).size).toBe(0)
  })
})

describe('describeAccount', () => {
  it('uses a GitHub name, username, picture and email', () => {
    expect(
      describeAccount({
        id: 'u1',
        email: 'builder@example.com',
        user_metadata: {
          full_name: 'Sam Builder',
          user_name: 'sambuilds',
          avatar_url: 'https://example.com/a.png',
        },
        app_metadata: { provider: 'github' },
      }),
    ).toEqual({
      id: 'u1',
      name: 'Sam Builder',
      detail: '@sambuilds',
      avatarUrl: 'https://example.com/a.png',
      provider: 'github',
      roblox: null,
      identityCount: 0,
    })
  })

  it('finds a linked Roblox account among the identities', () => {
    const account = describeAccount({
      id: 'u3',
      user_metadata: { user_name: 'sambuilds' },
      app_metadata: { provider: 'github' },
      identities: [
        { provider: 'github', identity_data: { user_name: 'sambuilds' } },
        {
          provider: 'custom:roblox',
          identity_data: {
            sub: '12345',
            name: 'Sam',
            preferred_username: 'sam_rbx',
          },
        },
      ],
    })
    expect(account.roblox).toEqual({
      userId: '12345',
      username: 'sam_rbx',
      displayName: 'Sam',
    })
    expect(account.identityCount).toBe(2)
  })

  it('handles Roblox, which gives no email', () => {
    const account = describeAccount({
      id: 'u2',
      user_metadata: {
        name: 'Builder',
        preferred_username: 'builder_123',
        picture: 'https://example.com/headshot.png',
      },
      app_metadata: { provider: 'custom:roblox' },
    })
    expect(account.name).toBe('Builder')
    expect(account.detail).toBe('@builder_123')
    expect(account.avatarUrl).toBe('https://example.com/headshot.png')
  })

  it('falls back to the username, then the email', () => {
    expect(
      describeAccount({ id: 'u3', user_metadata: { user_name: 'solo' } }).name,
    ).toBe('solo')
    const byEmail = describeAccount({ id: 'u4', email: 'a@example.com' })
    expect(byEmail.name).toBe('a@example.com')
    expect(byEmail.detail).toBeNull()
  })

  it('says "Signed in" when there is nothing to show', () => {
    expect(describeAccount({ id: 'u5' })).toMatchObject({
      name: 'Signed in',
      detail: null,
      avatarUrl: null,
    })
  })
})

describe('readSignInError', () => {
  it('treats access_denied as a cancel', () => {
    expect(readSignInError('?error=access_denied', '')).toBe(
      'Sign-in was cancelled.',
    )
  })

  it('reads the description, in the query or after #', () => {
    expect(
      readSignInError('', '#error=server_error&error_description=Bad+thing'),
    ).toBe("Couldn't sign in: Bad thing")
  })

  it('gives null for an ordinary address', () => {
    expect(readSignInError('?code=abc', '')).toBeNull()
  })
})

describe('withoutSignInError', () => {
  it('removes only the error parts', () => {
    expect(
      withoutSignInError(
        'https://udimo.app/?x=1&error=access_denied&error_description=No',
      ),
    ).toBe('https://udimo.app/?x=1')
    expect(withoutSignInError('https://udimo.app/#error=server_error')).toBe(
      'https://udimo.app/',
    )
  })
})

describe('readSignInRequest', () => {
  it('reads the provider the landing page asked for', () => {
    expect(readSignInRequest('?signin=github')).toBe('github')
    expect(readSignInRequest('?signin=google')).toBe('google')
    expect(readSignInRequest('?signin=roblox')).toBe('custom:roblox')
  })
  it('ignores capital letters and other parameters', () => {
    expect(readSignInRequest('?share=abc&signin=GitHub')).toBe('github')
  })
  it('is null with no request, or one it does not know', () => {
    expect(readSignInRequest('')).toBeNull()
    expect(readSignInRequest('?signin=')).toBeNull()
    expect(readSignInRequest('?signin=myspace')).toBeNull()
  })
})

describe('withoutSignInRequest', () => {
  it('removes the request and keeps the rest of the address', () => {
    expect(
      withoutSignInRequest('https://udimo.test/edit?share=abc&signin=github#x'),
    ).toBe('https://udimo.test/edit?share=abc#x')
  })
  it('leaves an address without one alone', () => {
    expect(withoutSignInRequest('https://udimo.test/edit')).toBe(
      'https://udimo.test/edit',
    )
  })
})

describe('robloxAccess', () => {
  const base = describeAccount({ id: 'u1' })

  it('asks to sign in when signed out', () => {
    expect(robloxAccess(null)).toEqual({
      ok: false,
      reason: 'Sign in with Roblox to use this.',
    })
  })

  it('asks to link when the account has no Roblox identity', () => {
    const access = robloxAccess(base)
    expect(access.ok).toBe(false)
    expect(!access.ok && access.reason).toMatch(/Link a Roblox account/)
  })

  it('names the feature in its reason', () => {
    expect(robloxAccess(null, 'see this image')).toEqual({
      ok: false,
      reason: 'Sign in with Roblox to see this image.',
    })
  })

  it('allows it with a linked Roblox account', () => {
    const roblox = { userId: '1', username: 'a', displayName: null }
    expect(robloxAccess({ ...base, roblox })).toEqual({ ok: true, roblox })
  })
})

describe('readSignInError for linking', () => {
  it('explains an account linked elsewhere', () => {
    expect(
      readSignInError(
        '?error=server_error&error_code=identity_already_exists',
        '',
      ),
    ).toBe('That account is already linked to another Udimo account.')
  })
})
