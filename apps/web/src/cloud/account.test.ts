import { describe, expect, it } from 'vitest'
import { countStored, deleteAccount, exportProjects } from './account.ts'
import { fakeServer } from './fakeServer.ts'

describe('countStored', () => {
  it('asks for counts only, not rows', async () => {
    const { client, requests } = fakeServer({
      body: null,
      headers: { 'Content-Range': '*/3' },
    })
    expect(await countStored(client, 'me')).toEqual({
      projects: 3,
      versions: 3,
    })
    // Only what's yours: not projects shared with you.
    expect(
      requests.every((r) => r.url.searchParams.get('owner_id') === 'eq.me'),
    ).toBe(true)
    expect(requests.map((r) => r.url.pathname).sort()).toEqual([
      '/rest/v1/project_versions',
      '/rest/v1/projects',
    ])
    expect(requests.every((r) => r.method === 'HEAD')).toBe(true)
  })
})

describe('exportProjects', () => {
  it('writes every project with its design, as JSON', async () => {
    const project = { format: 'udimo', version: 1, document: {} }
    const { client, requests } = fakeServer({
      body: [
        {
          name: 'ShopGui',
          created_at: 'c1',
          updated_at: 'u1',
          share_token: null,
          document: project,
        },
      ],
    })
    const text = await exportProjects(
      client,
      { id: 'me', name: 'Sam' },
      new Date('2026-12-20T10:00:00Z'),
    )
    expect(JSON.parse(text)).toEqual({
      format: 'udimo-account-export',
      exportedAt: '2026-12-20T10:00:00.000Z',
      account: { id: 'me', name: 'Sam' },
      projects: [
        {
          name: 'ShopGui',
          createdAt: 'c1',
          updatedAt: 'u1',
          shared: false,
          project,
        },
      ],
    })
    // Only your own projects, not ones shared with you.
    expect(requests[0].url.searchParams.get('owner_id')).toBe('eq.me')
  })
})

describe('deleteAccount', () => {
  it('calls the delete-account function', async () => {
    const { client, requests } = fakeServer({ body: { deleted: true } })
    await deleteAccount(client)
    expect(requests[0].method).toBe('POST')
    expect(requests[0].url.pathname).toBe('/functions/v1/delete-account')
  })

  it("passes on the function's reason when it fails", async () => {
    const { client } = fakeServer({
      status: 500,
      body: { error: 'The account couldn’t be deleted. Try again later.' },
    })
    await expect(deleteAccount(client)).rejects.toThrow(
      'The account couldn’t be deleted. Try again later.',
    )
  })
})
