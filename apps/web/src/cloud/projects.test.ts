import { createClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../model/document.ts'
import type { UiDocument } from '../model/types.ts'
import {
  CloudError,
  createProject,
  deleteProject,
  fromStored,
  listProjects,
  loadProject,
  projectName,
  saveProject,
  toStored,
} from './projects.ts'

// The real Supabase client, but its web requests go to `fetch` below instead
// of the internet. Each test says what the "server" answers, then checks the
// request Udimo sent: which table, which filters, what data.
function fakeServer(reply: { status?: number; body: unknown }) {
  const requests: { method: string; url: URL; body: unknown }[] = []
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({
      method: init?.method ?? 'GET',
      url: new URL(String(input)),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    return new Response(
      reply.status === 204 ? null : JSON.stringify(reply.body),
      {
        status: reply.status ?? 200,
        headers: { 'Content-Type': 'application/json' },
      },
    )
  }
  const client = createClient(
    'https://test.supabase.co',
    'sb_publishable_test',
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch },
    },
  )
  return { client, requests }
}

function documentNamed(name: string): UiDocument {
  const document = createEmptyDocument()
  document.nodes[document.rootId].name = name
  return document
}

const PICTURE = 'data:image/webp;base64,UklGRg=='

const ROW = {
  id: 'p1',
  name: 'ShopGui',
  updated_at: '2026-12-19T10:00:00.123456+00:00',
}

describe('listProjects', () => {
  it('asks for your projects, newest first, without their documents', async () => {
    const { client, requests } = fakeServer({
      body: [
        { ...ROW, thumbnail: PICTURE },
        { ...ROW, id: 'p2', thumbnail: null },
      ],
    })
    expect(await listProjects(client)).toEqual([
      {
        id: 'p1',
        name: 'ShopGui',
        updatedAt: ROW.updated_at,
        thumbnail: PICTURE,
      },
      { id: 'p2', name: 'ShopGui', updatedAt: ROW.updated_at, thumbnail: null },
    ])
    const { url } = requests[0]
    expect(url.pathname).toBe('/rest/v1/projects')
    expect(url.searchParams.get('select')).toBe('id,name,updated_at,thumbnail')
    expect(url.searchParams.get('order')).toBe('updated_at.desc')
  })

  it('turns a server error into a readable CloudError', async () => {
    const { client } = fakeServer({
      status: 500,
      body: { message: 'database is asleep', code: 'XX000' },
    })
    await expect(listProjects(client)).rejects.toThrow(
      "Couldn't load your projects. database is asleep",
    )
  })
})

describe('loadProject', () => {
  it('loads and checks the document', async () => {
    const document = documentNamed('ShopGui')
    const { client, requests } = fakeServer({
      body: { ...ROW, document: toStored(document) },
    })
    const project = await loadProject(client, 'p1')
    expect(project.name).toBe('ShopGui')
    expect(project.document.nodes[project.document.rootId].name).toBe('ShopGui')
    expect(requests[0].url.searchParams.get('id')).toBe('eq.p1')
  })

  it('says so when the project is gone', async () => {
    const { client } = fakeServer({ body: null })
    await expect(loadProject(client, 'gone')).rejects.toThrow(
      'This project no longer exists.',
    )
  })

  it('refuses a stored document that is not a project', async () => {
    const { client } = fakeServer({ body: { ...ROW, document: { nope: 1 } } })
    await expect(loadProject(client, 'p1')).rejects.toBeInstanceOf(CloudError)
  })
})

describe('createProject', () => {
  it('sends the name and the project file JSON, never the owner', async () => {
    const document = documentNamed('ShopGui')
    const { client, requests } = fakeServer({ status: 201, body: ROW })
    expect(await createProject(client, document)).toEqual({
      id: 'p1',
      name: 'ShopGui',
      updatedAt: ROW.updated_at,
    })
    const { method, body } = requests[0]
    expect(method).toBe('POST')
    expect(body).toEqual({ name: 'ShopGui', document: toStored(document) })
  })

  it('sends a picture when there is one', async () => {
    const { client, requests } = fakeServer({ status: 201, body: ROW })
    await createProject(client, documentNamed('ShopGui'), PICTURE)
    expect(requests[0].body).toMatchObject({ thumbnail: PICTURE })
  })

  it('explains a Row Level Security refusal', async () => {
    const { client } = fakeServer({
      status: 403,
      body: { message: 'new row violates row-level security', code: '42501' },
    })
    await expect(createProject(client, documentNamed('A'))).rejects.toThrow(
      "Couldn't save this project. Try signing in again.",
    )
  })

  it('explains a project that is too big', async () => {
    const { client } = fakeServer({
      status: 400,
      body: { message: 'violates check constraint', code: '23514' },
    })
    await expect(createProject(client, documentNamed('A'))).rejects.toThrow(
      /too big/,
    )
  })
})

describe('saveProject', () => {
  it('only updates the row if it has not changed since it was opened', async () => {
    const { client, requests } = fakeServer({
      body: [{ ...ROW, updated_at: '2026-12-19T11:00:00+00:00' }],
    })
    const result = await saveProject(
      client,
      'p1',
      documentNamed('ShopGui'),
      ROW.updated_at,
    )
    expect(result).toEqual({
      status: 'saved',
      project: {
        id: 'p1',
        name: 'ShopGui',
        updatedAt: '2026-12-19T11:00:00+00:00',
      },
    })
    const { method, url } = requests[0]
    expect(method).toBe('PATCH')
    expect(url.searchParams.get('id')).toBe('eq.p1')
    expect(url.searchParams.get('updated_at')).toBe(`eq.${ROW.updated_at}`)
  })

  it('keeps the saved picture unless given a new one', async () => {
    const { client, requests } = fakeServer({ body: [ROW] })
    await saveProject(client, 'p1', documentNamed('A'), ROW.updated_at)
    expect(requests[0].body).not.toHaveProperty('thumbnail')
    await saveProject(client, 'p1', documentNamed('A'), ROW.updated_at, PICTURE)
    expect(requests[1].body).toMatchObject({ thumbnail: PICTURE })
  })

  it('reports a conflict when no row matched', async () => {
    const { client } = fakeServer({ body: [] })
    expect(
      await saveProject(client, 'p1', documentNamed('A'), ROW.updated_at),
    ).toEqual({ status: 'conflict' })
  })
})

describe('deleteProject', () => {
  it('deletes by id', async () => {
    const { client, requests } = fakeServer({ status: 204, body: null })
    await deleteProject(client, 'p1')
    expect(requests[0].method).toBe('DELETE')
    expect(requests[0].url.searchParams.get('id')).toBe('eq.p1')
  })
})

describe('projectName', () => {
  it("uses the ScreenGui's name, cut to 100 characters", () => {
    expect(projectName(documentNamed('  HUD  '))).toBe('HUD')
    expect(projectName(documentNamed('x'.repeat(150)))).toHaveLength(100)
    expect(projectName(documentNamed('   '))).toBe('ScreenGui')
  })
})

describe('toStored and fromStored', () => {
  it('round-trips a document', () => {
    const document = documentNamed('RoundTrip')
    expect(fromStored(toStored(document))).toEqual(
      fromStored(JSON.parse(JSON.stringify(toStored(document)))),
    )
    expect(toStored(document)).toMatchObject({ format: 'udimo', version: 1 })
  })
})
