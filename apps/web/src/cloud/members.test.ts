import { describe, expect, it } from 'vitest'
import { fakeServer } from './fakeServer.ts'
import {
  disableInvite,
  enableInvite,
  getInviteToken,
  inviteUrl,
  joinProject,
  listMembers,
  readAccessNote,
  readInviteToken,
  removeMember,
  withoutInviteToken,
} from './members.ts'

const TOKEN = '0123456789abcdef0123456789abcdef'

describe('getInviteToken', () => {
  it("reads one project's token", async () => {
    const { client, requests } = fakeServer({ body: { token: TOKEN } })
    expect(await getInviteToken(client, 'p1')).toBe(TOKEN)
    expect(requests[0].url.pathname).toBe('/rest/v1/project_invites')
    expect(requests[0].url.searchParams.get('project_id')).toBe('eq.p1')
  })

  it('gives null for a project without an invite link', async () => {
    const { client } = fakeServer({ body: null })
    expect(await getInviteToken(client, 'p1')).toBeNull()
  })
})

describe('enableInvite', () => {
  it('adds the row and returns the token the database made', async () => {
    const { client, requests } = fakeServer({ body: { token: TOKEN } })
    expect(await enableInvite(client, 'p1')).toBe(TOKEN)
    expect(requests[0].method).toBe('POST')
    // Only the project is sent: the token is never chosen by the browser.
    expect(requests[0].body).toEqual({ project_id: 'p1' })
  })

  it('says so when the database refuses (not the owner)', async () => {
    const { client } = fakeServer({
      status: 403,
      body: { message: 'not allowed', code: '42501' },
    })
    await expect(enableInvite(client, 'p1')).rejects.toThrow(
      /Couldn't make a link/,
    )
  })
})

describe('disableInvite', () => {
  it("deletes the project's invite row", async () => {
    const { client, requests } = fakeServer({ status: 204, body: null })
    await disableInvite(client, 'p1')
    expect(requests[0].method).toBe('DELETE')
    expect(requests[0].url.searchParams.get('project_id')).toBe('eq.p1')
  })
})

describe('joinProject', () => {
  it('sends the token and returns the project joined', async () => {
    const { client, requests } = fakeServer({ body: 'p1' })
    expect(await joinProject(client, TOKEN)).toBe('p1')
    expect(requests[0].url.pathname).toBe('/rest/v1/rpc/join_project')
    expect(requests[0].body).toEqual({ invite_token: TOKEN })
  })

  it("says so when the link doesn't work", async () => {
    const { client } = fakeServer({ body: null })
    await expect(joinProject(client, TOKEN)).rejects.toThrow(/doesn't work/)
  })
})

describe('listMembers', () => {
  it('reads names and pictures', async () => {
    const { client, requests } = fakeServer({
      body: [
        { user_id: 'u1', name: 'Sam', avatar_url: 'https://pics.test/sam.png' },
        { user_id: 'u2', name: null, avatar_url: null },
      ],
    })
    expect(await listMembers(client, 'p1')).toEqual([
      { userId: 'u1', name: 'Sam', avatarUrl: 'https://pics.test/sam.png' },
      { userId: 'u2', name: null, avatarUrl: null },
    ])
    expect(requests[0].body).toEqual({ target_project_id: 'p1' })
  })

  it('drops a picture address that is not plain https', async () => {
    const { client } = fakeServer({
      body: [
        { user_id: 'u1', name: 'A', avatar_url: 'javascript:alert(1)' },
        { user_id: 'u2', name: 'B', avatar_url: 'http://pics.test/b.png' },
        { user_id: 'u3', name: 'C', avatar_url: 'not an address' },
      ],
    })
    const members = await listMembers(client, 'p1')
    expect(members.map((member) => member.avatarUrl)).toEqual([
      null,
      null,
      null,
    ])
  })
})

describe('removeMember', () => {
  it('deletes that one membership', async () => {
    const { client, requests } = fakeServer({ status: 204, body: null })
    await removeMember(client, 'p1', 'u1')
    const { method, url } = requests[0]
    expect(method).toBe('DELETE')
    expect(url.pathname).toBe('/rest/v1/project_members')
    expect(url.searchParams.get('project_id')).toBe('eq.p1')
    expect(url.searchParams.get('user_id')).toBe('eq.u1')
  })
})

describe('invite link addresses', () => {
  const location = { origin: 'https://udimo.test', pathname: '/edit' }

  it('builds the link', () => {
    expect(inviteUrl(TOKEN, location)).toBe(
      `https://udimo.test/edit?invite=${TOKEN}`,
    )
  })

  it('reads a token only when it looks like one', () => {
    expect(readInviteToken(`?invite=${TOKEN}`)).toBe(TOKEN)
    expect(readInviteToken('?invite=nope')).toBeNull()
    expect(readInviteToken('')).toBeNull()
  })

  it('removes the token and keeps the rest', () => {
    expect(
      withoutInviteToken(`https://udimo.test/edit?invite=${TOKEN}&x=1`),
    ).toBe('https://udimo.test/edit?x=1')
  })
})

describe('readAccessNote', () => {
  it('reads whose access changed', () => {
    expect(readAccessNote({ userId: 'u2' })).toEqual({ userId: 'u2' })
  })

  it('refuses anything else', () => {
    expect(readAccessNote(null)).toBeNull()
    expect(readAccessNote({})).toBeNull()
    expect(readAccessNote({ userId: 7 })).toBeNull()
    expect(readAccessNote({ userId: 'x'.repeat(200) })).toBeNull()
  })
})
