import { describe, expect, it } from 'vitest'
import { fakeServer } from './fakeServer.ts'
import {
  authorizeUrl,
  createPkce,
  displayNameFor,
  exchangeCode,
  readCallback,
  uploadImage,
  type UploadToken,
} from './robloxUpload.ts'

describe('createPkce', () => {
  it('makes a new secret each time, with its fingerprint', async () => {
    const first = await createPkce()
    const second = await createPkce()
    expect(first.verifier).not.toBe(second.verifier)
    expect(first.verifier).toMatch(/^[\w-]{43}$/)
    expect(first.challenge).toMatch(/^[\w-]{43}$/) // SHA-256, base64url
    expect(first.challenge).not.toBe(first.verifier)
  })
})

describe('authorizeUrl', () => {
  it("builds the address of Roblox's permission page", () => {
    const url = new URL(
      authorizeUrl({
        clientId: 'app1',
        redirectUri: 'https://udimo.test/roblox-upload.html',
        challenge: 'abc',
        state: 'xyz',
      }),
    )
    expect(url.origin + url.pathname).toBe(
      'https://apis.roblox.com/oauth/v1/authorize',
    )
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'app1',
      redirect_uri: 'https://udimo.test/roblox-upload.html',
      scope: 'openid asset:read asset:write',
      response_type: 'code',
      code_challenge: 'abc',
      code_challenge_method: 'S256',
      state: 'xyz',
    })
  })
})

describe('readCallback', () => {
  it('returns the code when the state matches', () => {
    expect(readCallback('?code=c1&state=s1', 's1')).toBe('c1')
  })

  it("refuses an answer to someone else's request", () => {
    expect(() => readCallback('?code=c1&state=other', 's1')).toThrow(
      'Roblox didn’t give permission',
    )
  })

  it('says so when the user pressed Cancel', () => {
    expect(() => readCallback('?error=access_denied&state=s1', 's1')).toThrow(
      'Upload cancelled.',
    )
  })
})

describe('exchangeCode', () => {
  it('asks the function and works out when the token runs out', async () => {
    const { client, requests } = fakeServer({
      body: { accessToken: 't', userId: '42', expiresIn: 900 },
    })
    const token = await exchangeCode(client, 'c1', 'v1', 1_000_000)
    expect(requests[0].url.pathname).toBe('/functions/v1/roblox-upload-token')
    expect(requests[0].body).toEqual({ code: 'c1', verifier: 'v1' })
    // 900 seconds, less a minute's margin.
    expect(token).toEqual({
      accessToken: 't',
      userId: '42',
      expiresAt: 1_000_000 + 840_000,
    })
  })

  it("passes on the function's reason when it refuses", async () => {
    const { client } = fakeServer({
      status: 403,
      body: { error: 'That isn’t the Roblox account linked to Udimo.' },
    })
    await expect(exchangeCode(client, 'c', 'v')).rejects.toThrow(
      'That isn’t the Roblox account linked to Udimo.',
    )
  })
})

describe('displayNameFor', () => {
  it("uses the file's name without its ending", () => {
    expect(displayNameFor('Coin Icon.png')).toBe('Coin Icon')
    expect(displayNameFor('.png')).toBe('Image')
    expect(displayNameFor('a'.repeat(80) + '.jpg')).toHaveLength(50)
  })
})

describe('uploadImage', () => {
  const token: UploadToken = { accessToken: 'tok', userId: '42', expiresAt: 0 }
  const png = new Blob(['x'], { type: 'image/png' })

  // A stand-in for Roblox: answers each request with the next reply.
  function roblox(...replies: { status?: number; body: unknown }[]) {
    const requests: { url: string; init?: RequestInit }[] = []
    const send = (async (url: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(url), init })
      const reply = replies.shift()!
      return Response.json(reply.body, { status: reply.status ?? 200 })
    }) as typeof fetch
    return { send, requests }
  }
  const upload = (send: typeof fetch) =>
    uploadImage({
      token,
      png,
      fileName: 'Coin.png',
      fetch: send,
      wait: async () => {},
    })

  it('uploads as an Image, then checks until Roblox is done', async () => {
    const { send, requests } = roblox(
      { body: { path: 'operations/op1' } },
      { body: { path: 'operations/op1', done: false } },
      {
        body: {
          done: true,
          response: {
            assetId: '987',
            moderationResult: { moderationState: 'Reviewing' },
          },
        },
      },
    )
    expect(await upload(send)).toBe('987')

    expect(requests[0].url).toBe('https://apis.roblox.com/assets/v1/assets')
    expect(requests[0].init?.method).toBe('POST')
    expect(requests[0].init?.headers).toEqual({ Authorization: 'Bearer tok' })
    const form = requests[0].init?.body as FormData
    expect(JSON.parse(String(form.get('request')))).toEqual({
      assetType: 'Image',
      displayName: 'Coin',
      description: 'Uploaded with Udimo',
      creationContext: { creator: { userId: '42' } },
    })
    expect(form.get('fileContent')).toBeInstanceOf(Blob)
    expect(requests[1].url).toBe(
      'https://apis.roblox.com/assets/v1/operations/op1',
    )
  })

  it("passes on Roblox's reason when it refuses", async () => {
    const { send } = roblox({
      status: 403,
      body: { code: 'PERMISSION_DENIED', message: 'IdVerification required' },
    })
    await expect(upload(send)).rejects.toThrow(
      'Roblox refused the upload: IdVerification required',
    )
  })

  it('says so when moderation rejects the picture', async () => {
    const { send } = roblox({
      body: {
        done: true,
        response: {
          assetId: '5',
          moderationResult: { moderationState: 'Rejected' },
        },
      },
    })
    await expect(upload(send)).rejects.toThrow('moderation rejected')
  })

  it('only follows an operation path that looks like one', async () => {
    const { send, requests } = roblox({
      body: { path: '../../oauth/v1/userinfo' },
    })
    await expect(upload(send)).rejects.toThrow('taking a long time')
    expect(requests).toHaveLength(1)
  })
})
