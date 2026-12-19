import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../model/document.ts'
import { fakeServer } from './fakeServer.ts'
import { toStored } from './projects.ts'
import {
  disableShare,
  enableShare,
  getShareToken,
  loadSharedProject,
  readShareToken,
  shareUrl,
  withoutShareToken,
} from './sharing.ts'

const TOKEN = '0123456789abcdef0123456789abcdef'

describe('getShareToken', () => {
  it("reads one project's token", async () => {
    const { client, requests } = fakeServer({ body: { share_token: TOKEN } })
    expect(await getShareToken(client, 'p1')).toBe(TOKEN)
    expect(requests[0].url.searchParams.get('select')).toBe('share_token')
    expect(requests[0].url.searchParams.get('id')).toBe('eq.p1')
  })

  it('gives null for a project that is not shared', async () => {
    const { client } = fakeServer({ body: { share_token: null } })
    expect(await getShareToken(client, 'p1')).toBeNull()
  })
})

describe('enableShare', () => {
  it('asks the database to make the token', async () => {
    const { client, requests } = fakeServer({ body: TOKEN })
    expect(await enableShare(client, 'p1')).toBe(TOKEN)
    expect(requests[0].method).toBe('POST')
    expect(requests[0].url.pathname).toBe('/rest/v1/rpc/enable_project_share')
    expect(requests[0].body).toEqual({ target_project_id: 'p1' })
  })

  it("says so when the project isn't found (or isn't yours)", async () => {
    const { client } = fakeServer({ body: null })
    await expect(enableShare(client, 'p1')).rejects.toThrow(/wasn't found/)
  })
})

describe('disableShare', () => {
  it('clears the token', async () => {
    const { client, requests } = fakeServer({ status: 204, body: null })
    await disableShare(client, 'p1')
    expect(requests[0].method).toBe('PATCH')
    expect(requests[0].body).toEqual({ share_token: null })
  })
})

describe('loadSharedProject', () => {
  it('loads and checks the shared design', async () => {
    const document = createEmptyDocument()
    const { client, requests } = fakeServer({
      body: [{ name: 'ShopGui', document: toStored(document) }],
    })
    const shared = await loadSharedProject(client, TOKEN)
    expect(shared.name).toBe('ShopGui')
    expect(shared.document.rootId).toBe(document.rootId)
    expect(requests[0].url.pathname).toBe('/rest/v1/rpc/get_shared_project')
    expect(requests[0].body).toEqual({ token: TOKEN })
  })

  it('explains a link that was turned off', async () => {
    const { client } = fakeServer({ body: [] })
    await expect(loadSharedProject(client, TOKEN)).rejects.toThrow(
      "This link doesn't work. It may have been turned off.",
    )
  })
})

describe('share links in the address', () => {
  it('makes a link on this site', () => {
    expect(
      shareUrl(TOKEN, { origin: 'https://udimo.app', pathname: '/' }),
    ).toBe(`https://udimo.app/?share=${TOKEN}`)
  })

  it('reads only a well-formed token', () => {
    expect(readShareToken(`?share=${TOKEN}`)).toBe(TOKEN)
    expect(readShareToken('?share=nope')).toBeNull()
    expect(readShareToken('')).toBeNull()
  })

  it('removes the token and keeps the rest', () => {
    expect(withoutShareToken(`https://udimo.app/?x=1&share=${TOKEN}`)).toBe(
      'https://udimo.app/?x=1',
    )
  })
})
