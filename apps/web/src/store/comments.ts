import { create } from 'zustand'
import {
  addComment,
  deleteComment,
  listComments,
  setResolved,
  type Thread,
  threadsOf,
} from '../cloud/comments.ts'
import { supabase } from '../lib/supabase.ts'

// The open project's comments (editor/comments/), and whether their panel
// is open. Comments exist for cloud projects opened while signed in: the
// same projects that get a live channel, so store/presence.ts says which
// project (showCommentsOf). After each change of yours the others are told
// on that channel (presence.ts fills in `commentsLink`), and their editors
// load the list again.

interface CommentsState {
  /** The project whose comments these are, or null: no comments here. */
  projectId: string | null
  threads: Thread[]
  /** The latest thing that went wrong, shown in the panel. */
  error: string | null
  open: boolean
  showResolved: boolean
}

export const useComments = create<CommentsState>()(() => ({
  projectId: null,
  threads: [],
  error: null,
  open: false,
  showResolved: false,
}))

/** How store/presence.ts and this file reach each other. */
export const commentsLink = {
  /** Tells the others in the project that comments changed. */
  announce: () => {},
}

export function setCommentsOpen(open: boolean) {
  useComments.setState({ open, error: null })
}

export function setShowResolved(showResolved: boolean) {
  useComments.setState({ showResolved })
}

// Each load gets a number, so an answer that arrives after a newer load
// started (or after switching project) is thrown away.
let loads = 0

/** Loads the open project's comments again. */
export async function reloadComments() {
  const { projectId } = useComments.getState()
  if (!projectId || !supabase) return
  const load = ++loads
  try {
    const comments = await listComments(supabase, projectId)
    if (load !== loads) return
    useComments.setState({ threads: threadsOf(comments) })
  } catch (error) {
    if (load !== loads) return
    useComments.setState({ error: messageOf(error) })
  }
}

// Runs one change, then reloads and tells the others. Returns whether it
// worked, so a text box is only cleared when the comment was saved.
async function change(run: (projectId: string) => Promise<void>) {
  const { projectId } = useComments.getState()
  if (!projectId) return false
  try {
    await run(projectId)
  } catch (error) {
    useComments.setState({ error: messageOf(error) })
    return false
  }
  useComments.setState({ error: null })
  await reloadComments()
  commentsLink.announce()
  return true
}

export function postComment(nodeId: string, body: string, parentId?: string) {
  return change((projectId) =>
    addComment(supabase!, projectId, nodeId, body, parentId ?? null),
  )
}

export function resolveThread(commentId: string, resolved: boolean) {
  return change(() => setResolved(supabase!, commentId, resolved))
}

export function removeComment(commentId: string) {
  return change(() => deleteComment(supabase!, commentId))
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Shows the comments of another project (null: none). Called by
 * store/presence.ts whenever it joins or leaves a project's channel, since
 * comments exist for exactly those projects.
 */
export function showCommentsOf(projectId: string | null) {
  if (projectId === useComments.getState().projectId) return
  loads++ // ignore any load still on its way
  useComments.setState({
    projectId,
    threads: [],
    error: null,
    // The panel closes when there's nothing to comment on.
    ...(projectId ? {} : { open: false }),
  })
  void reloadComments()
}
