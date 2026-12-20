import type { SupabaseClient } from '@supabase/supabase-js'
import { CloudError } from './projects.ts'

// Comments pinned to elements of a cloud project: rows of the
// `project_comments` table (see the create_project_comments migration).
// Plain TypeScript, tested with the fake server like the rest of src/cloud/.
//
// A comment sits on one element (its node id). A reply is a comment with a
// parent; a top-level comment and its replies make a thread, which can be
// resolved. Comments aren't part of the document, so they're never undone
// or exported.

/** Sent on the project's live channel after any comment changes. */
export const COMMENTS_EVENT = 'comments'

/** The longest comment the database accepts. */
export const MAX_COMMENT_LENGTH = 2000

export interface ProjectComment {
  id: string
  parentId: string | null
  nodeId: string
  authorId: string
  /** From the author's sign-in provider, if it gave one. */
  authorName: string | null
  authorAvatarUrl: string | null
  body: string
  resolved: boolean
  createdAt: string
}

/** A top-level comment and its replies, oldest first. */
export interface Thread {
  comment: ProjectComment
  replies: ProjectComment[]
}

/** A project's comments, oldest first, with each author's name. */
export async function listComments(
  client: SupabaseClient,
  projectId: string,
): Promise<ProjectComment[]> {
  const { data, error } = await client.rpc('get_project_comments', {
    target_project_id: projectId,
  })
  if (error)
    throw new CloudError(`Couldn't load the comments. ${error.message}`)
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    parentId: typeof row.parent_id === 'string' ? row.parent_id : null,
    nodeId: String(row.node_id),
    authorId: String(row.author_id),
    authorName: typeof row.author_name === 'string' ? row.author_name : null,
    authorAvatarUrl:
      typeof row.author_avatar_url === 'string' ? row.author_avatar_url : null,
    body: String(row.body),
    resolved: row.resolved === true,
    createdAt: String(row.created_at),
  }))
}

/**
 * Adds a comment on an element, or a reply to a comment (then the
 * database pins it to the parent's element), and returns its id. The
 * author is whoever is signed in: the database fills that in.
 */
export async function addComment(
  client: SupabaseClient,
  projectId: string,
  nodeId: string,
  body: string,
  parentId: string | null = null,
): Promise<string> {
  const text = body.trim()
  if (text === '') throw new CloudError('Write something first.')
  if (text.length > MAX_COMMENT_LENGTH)
    throw new CloudError(
      `Comments can be up to ${MAX_COMMENT_LENGTH} characters.`,
    )
  const { data, error } = await client
    .from('project_comments')
    .insert({
      project_id: projectId,
      node_id: nodeId,
      body: text,
      ...(parentId ? { parent_id: parentId } : {}),
    })
    .select('id')
    .single()
  if (error) throw new CloudError(`Couldn't add the comment. ${error.message}`)
  return String(data.id)
}

/** Marks a thread resolved, or opens it again. */
export async function setResolved(
  client: SupabaseClient,
  commentId: string,
  resolved: boolean,
): Promise<void> {
  const { error } = await client
    .from('project_comments')
    .update({ resolved })
    .eq('id', commentId)
  if (error)
    throw new CloudError(`Couldn't update the comment. ${error.message}`)
}

/** Deletes a comment, and its replies if it has any. */
export async function deleteComment(
  client: SupabaseClient,
  commentId: string,
): Promise<void> {
  const { error } = await client
    .from('project_comments')
    .delete()
    .eq('id', commentId)
  if (error)
    throw new CloudError(`Couldn't delete the comment. ${error.message}`)
}

/**
 * Groups comments into threads, newest thread first, each with its replies
 * oldest first. A reply whose parent is missing is left out.
 */
export function threadsOf(comments: ProjectComment[]): Thread[] {
  const threads = new Map<string, Thread>()
  for (const comment of comments) {
    if (comment.parentId === null) {
      threads.set(comment.id, { comment, replies: [] })
    }
  }
  for (const comment of comments) {
    if (comment.parentId !== null) {
      threads.get(comment.parentId)?.replies.push(comment)
    }
  }
  const byTime = (a: ProjectComment, b: ProjectComment) =>
    a.createdAt.localeCompare(b.createdAt)
  const list = [...threads.values()]
  for (const thread of list) thread.replies.sort(byTime)
  return list.sort((a, b) => byTime(b.comment, a.comment))
}

/** How many open (not resolved) threads each element has. */
export function openCountByNode(threads: Thread[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const { comment } of threads) {
    if (!comment.resolved) {
      counts[comment.nodeId] = (counts[comment.nodeId] ?? 0) + 1
    }
  }
  return counts
}
