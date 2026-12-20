import { describe, expect, it } from 'vitest'
import {
  addComment,
  deleteComment,
  listComments,
  openCountByNode,
  type ProjectComment,
  setResolved,
  threadsOf,
} from './comments.ts'
import { fakeServer } from './fakeServer.ts'

function comment(
  id: string,
  createdAt: string,
  extra: Partial<ProjectComment> = {},
): ProjectComment {
  return {
    id,
    parentId: null,
    nodeId: 'n1',
    authorId: 'u1',
    authorName: 'Ada',
    authorAvatarUrl: null,
    body: 'Hi',
    resolved: false,
    createdAt,
    ...extra,
  }
}

describe('listComments', () => {
  it("asks the database for one project's comments with names", async () => {
    const { client, requests } = fakeServer({
      body: [
        {
          id: 'c1',
          parent_id: null,
          node_id: 'n1',
          author_id: 'u1',
          author_name: 'Ada',
          author_avatar_url: null,
          body: 'Move this left',
          resolved: false,
          created_at: 't1',
        },
      ],
    })
    expect(await listComments(client, 'p1')).toEqual([
      comment('c1', 't1', { body: 'Move this left' }),
    ])
    expect(requests[0].url.pathname).toBe('/rest/v1/rpc/get_project_comments')
    expect(requests[0].body).toEqual({ target_project_id: 'p1' })
  })
})

describe('addComment', () => {
  it('sends the project, element and trimmed text, never the author', async () => {
    const { client, requests } = fakeServer({ status: 201, body: { id: 'c9' } })
    expect(await addComment(client, 'p1', 'n1', '  Bigger please \n')).toBe(
      'c9',
    )
    expect(requests[0].method).toBe('POST')
    expect(requests[0].body).toEqual({
      project_id: 'p1',
      node_id: 'n1',
      body: 'Bigger please',
    })
  })

  it('sends the parent for a reply', async () => {
    const { client, requests } = fakeServer({ status: 201, body: { id: 'c9' } })
    await addComment(client, 'p1', 'n1', 'Done', 'c1')
    expect(requests[0].body).toMatchObject({ parent_id: 'c1' })
  })

  it('refuses empty and too-long text without asking the server', async () => {
    const { client, requests } = fakeServer({ status: 201, body: null })
    await expect(addComment(client, 'p1', 'n1', '   ')).rejects.toThrow()
    await expect(
      addComment(client, 'p1', 'n1', 'x'.repeat(2001)),
    ).rejects.toThrow(/2000/)
    expect(requests).toHaveLength(0)
  })
})

describe('setResolved and deleteComment', () => {
  it('changes only `resolved` on one comment', async () => {
    const { client, requests } = fakeServer({ status: 204, body: null })
    await setResolved(client, 'c1', true)
    expect(requests[0].method).toBe('PATCH')
    expect(requests[0].url.searchParams.get('id')).toBe('eq.c1')
    expect(requests[0].body).toEqual({ resolved: true })
  })

  it('deletes one comment', async () => {
    const { client, requests } = fakeServer({ status: 204, body: null })
    await deleteComment(client, 'c1')
    expect(requests[0].method).toBe('DELETE')
    expect(requests[0].url.searchParams.get('id')).toBe('eq.c1')
  })
})

describe('threadsOf', () => {
  it('puts replies under their comment, newest thread first', () => {
    const threads = threadsOf([
      comment('a', 't1'),
      comment('b', 't2'),
      comment('r2', 't4', { parentId: 'a' }),
      comment('r1', 't3', { parentId: 'a' }),
      comment('lost', 't5', { parentId: 'gone' }),
    ])
    expect(threads.map((thread) => thread.comment.id)).toEqual(['b', 'a'])
    expect(threads[1].replies.map((reply) => reply.id)).toEqual(['r1', 'r2'])
  })
})

describe('openCountByNode', () => {
  it('counts open threads per element', () => {
    const threads = threadsOf([
      comment('a', 't1'),
      comment('b', 't2'),
      comment('c', 't3', { nodeId: 'n2', resolved: true }),
      comment('r', 't4', { parentId: 'a' }),
    ])
    expect(openCountByNode(threads)).toEqual({ n1: 2 })
  })
})
