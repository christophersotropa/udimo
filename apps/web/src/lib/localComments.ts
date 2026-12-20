import { MAX_COMMENT_LENGTH, type ProjectComment } from '../cloud/comments.ts'

// Comments on the design on this device (not a cloud project): notes to
// yourself, kept in this browser's localStorage beside the autosaved design
// (store/autosave.ts). They work like cloud comments (same shape, threads,
// resolve) but never leave the browser, and they're never part of the
// design itself, so they're never exported. When the design is first saved
// to the cloud they're carried over as real comments (store/comments.ts).
//
// Plain functions on a list, each returning a new list, so they're easy to
// test (localComments.test.ts).

export const LOCAL_COMMENTS_KEY = 'udimo:local-comments'

/** Who a local comment is by: your account, or "You" without one. */
export interface LocalAuthor {
  id: string
  name: string | null
  avatarUrl: string | null
}

/** The author id used for comments made while signed out. */
export const NO_ACCOUNT_ID = 'local'

/** The stored comments, or none if there aren't any or they can't be read. */
export function readLocalComments(
  storage: Pick<Storage, 'getItem'> | null,
): ProjectComment[] {
  try {
    const text = storage?.getItem(LOCAL_COMMENTS_KEY)
    if (!text) return []
    const list: unknown = JSON.parse(text)
    return Array.isArray(list) ? list.filter(isComment) : []
  } catch {
    // Broken notes must never stop the editor from opening.
    return []
  }
}

/** Stores the comments (an empty list removes the entry). */
export function writeLocalComments(
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null,
  comments: ProjectComment[],
) {
  try {
    if (comments.length === 0) storage?.removeItem(LOCAL_COMMENTS_KEY)
    else storage?.setItem(LOCAL_COMMENTS_KEY, JSON.stringify(comments))
  } catch {
    // Storage full or blocked: the notes last until the tab closes.
  }
}

/**
 * Adds a comment on an element, or a reply (pinned to its parent's
 * element, like the database does). Empty or too-long text, or a reply to
 * a missing or nested comment, changes nothing.
 */
export function addLocalComment(
  comments: ProjectComment[],
  input: {
    id: string
    nodeId: string
    body: string
    parentId?: string | null
    author: LocalAuthor
    now: string
  },
): ProjectComment[] {
  const body = input.body.trim()
  if (body === '' || body.length > MAX_COMMENT_LENGTH) return comments
  let nodeId = input.nodeId
  const parentId = input.parentId ?? null
  if (parentId !== null) {
    const parent = comments.find((comment) => comment.id === parentId)
    if (!parent || parent.parentId !== null) return comments
    nodeId = parent.nodeId
  }
  return [
    ...comments,
    {
      id: input.id,
      parentId,
      nodeId,
      authorId: input.author.id,
      authorName: input.author.name,
      authorAvatarUrl: input.author.avatarUrl,
      body,
      resolved: false,
      createdAt: input.now,
    },
  ]
}

/** Marks a thread resolved, or opens it again (top-level comments only). */
export function resolveLocalComment(
  comments: ProjectComment[],
  id: string,
  resolved: boolean,
): ProjectComment[] {
  return comments.map((comment) =>
    comment.id === id && comment.parentId === null
      ? { ...comment, resolved }
      : comment,
  )
}

/** Deletes a comment and its replies. */
export function deleteLocalComment(
  comments: ProjectComment[],
  id: string,
): ProjectComment[] {
  return comments.filter(
    (comment) => comment.id !== id && comment.parentId !== id,
  )
}

// A stored comment, checked field by field: localStorage can hold anything.
function isComment(value: unknown): value is ProjectComment {
  if (typeof value !== 'object' || value === null) return false
  const c = value as Record<string, unknown>
  const text = (key: string) => typeof c[key] === 'string'
  const textOrNull = (key: string) => c[key] === null || text(key)
  return (
    text('id') &&
    textOrNull('parentId') &&
    text('nodeId') &&
    text('authorId') &&
    textOrNull('authorName') &&
    textOrNull('authorAvatarUrl') &&
    text('body') &&
    typeof c.resolved === 'boolean' &&
    text('createdAt')
  )
}
