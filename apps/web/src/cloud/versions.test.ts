import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../model/document.ts'
import { fakeServer } from './fakeServer.ts'
import { toStored } from './projects.ts'
import { addVersion, listVersions, loadVersion } from './versions.ts'

const PICTURE = 'data:image/jpeg;base64,/9j/4AA='

describe('listVersions', () => {
  it("asks for one project's versions, newest first, without documents", async () => {
    const { client, requests } = fakeServer({
      body: [
        { id: 'v2', kind: 'manual', created_at: 't2', thumbnail: PICTURE },
        { id: 'v1', kind: 'auto', created_at: 't1', thumbnail: null },
      ],
    })
    expect(await listVersions(client, 'p1')).toEqual([
      { id: 'v2', kind: 'manual', createdAt: 't2', thumbnail: PICTURE },
      { id: 'v1', kind: 'auto', createdAt: 't1', thumbnail: null },
    ])
    const { url } = requests[0]
    expect(url.pathname).toBe('/rest/v1/project_versions')
    expect(url.searchParams.get('select')).toBe('id,kind,created_at,thumbnail')
    expect(url.searchParams.get('project_id')).toBe('eq.p1')
    expect(url.searchParams.get('order')).toBe('created_at.desc')
  })
})

describe('loadVersion', () => {
  it("loads and checks a version's document", async () => {
    const document = createEmptyDocument()
    const { client } = fakeServer({ body: { document: toStored(document) } })
    const loaded = await loadVersion(client, 'v1')
    expect(loaded.rootId).toBe(document.rootId)
  })

  it('says so when the version is gone', async () => {
    const { client } = fakeServer({ body: null })
    await expect(loadVersion(client, 'gone')).rejects.toThrow(
      'This version no longer exists.',
    )
  })
})

describe('addVersion', () => {
  it('sends the project, kind, document and picture, never the owner', async () => {
    const document = createEmptyDocument()
    const { client, requests } = fakeServer({ status: 201, body: null })
    await addVersion(client, 'p1', document, 'manual', PICTURE)
    expect(requests[0].method).toBe('POST')
    expect(requests[0].body).toEqual({
      project_id: 'p1',
      kind: 'manual',
      document: toStored(document),
      thumbnail: PICTURE,
    })
  })

  it('leaves the picture out when there is none', async () => {
    const { client, requests } = fakeServer({ status: 201, body: null })
    await addVersion(client, 'p1', createEmptyDocument(), 'auto')
    expect(requests[0].body).not.toHaveProperty('thumbnail')
  })
})
