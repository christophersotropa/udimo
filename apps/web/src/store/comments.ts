import { create } from 'zustand'
import {
  addComment,
  deleteComment,
  listComments,
  type ProjectComment,
  setResolved,
  type Thread,
  threadsOf,
} from '../cloud/comments.ts'
import { createId } from '../lib/ids.ts'
import {
  addLocalComment,
  deleteLocalComment,
  type LocalAuthor,
  NO_ACCOUNT_ID,
  readLocalComments,
  resolveLocalComment,
  writeLocalComments,
} from '../lib/localComments.ts'
import { supabase } from '../lib/supabase.ts'
import { useAuthStore } from './authStore.ts'
import { getBrowserStorage } from './autosave.ts'
import { cloud, together } from './cloud.ts'
import { useShareView } from './shareView.ts'

// The open design's comments (editor/comments/), and whether their panel
// is open. Two kinds, shown the same way:
//
// - Cloud comments, on a cloud project opened while signed in: the same
//   projects that get a live channel, so store/presence.ts says which
//   project (showCommentsOf). After each change of yours the others are
//   told on that channel (presence.ts fills in `commentsLink`), and their
//   editors load the list again.
// - Local comments, on the design on this device: notes to yourself, kept
//   in this browser (lib/localComments.ts). They're dropped when another
//   design replaces this one, and carried over as cloud comments when the
//   design is first saved to the cloud.

interface CommentsState {
  /** The cloud project whose comments these are, if any. */
  projectId: string | null
  /** True when these are the local design's comments. */
  local: boolean
  threads: Thread[]
  /** The latest thing that went wrong, shown in the panel. */
  error: string | null
  open: boolean
  showResolved: boolean
}

export const useComments = create<CommentsState>()(() => ({
  projectId: null,
  local: false,
  threads: [],
  error: null,
  open: false,
  showResolved: false,
}))

/** True when the open design can have comments. */
export function canComment(state: CommentsState): boolean {
  return state.projectId !== null || state.local
}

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

// ---------- Local comments ----------

const storage = getBrowserStorage()
// The local design's comments, kept here and in localStorage.
let localComments: ProjectComment[] = readLocalComments(storage)

function setLocal(comments: ProjectComment[]) {
  localComments = comments
  writeLocalComments(storage, comments)
  if (useComments.getState().local) {
    useComments.setState({ threads: threadsOf(comments) })
  }
}

// Who a new local comment is by: your account, or "You" when signed out.
function localAuthor(): LocalAuthor {
  const account = useAuthStore.getState().account
  return account
    ? { id: account.id, name: account.name, avatarUrl: account.avatarUrl }
    : { id: NO_ACCOUNT_ID, name: null, avatarUrl: null }
}

/**
 * Forgets the local design's comments. Called when another design
 * replaces it (File › New, a template, opening a file or a cloud project).
 */
export function clearLocalComments() {
  setLocal([])
}

// Set while a newly created cloud project's comments couldn't all be
// carried over: the rest are kept, not cleared when the link appears.
let keepLocal = false

/**
 * Carries the local design's comments over to the cloud project it just
 * became, thread by thread (resolved ones stay resolved). They become
 * yours, dated now. Whatever couldn't be sent stays local.
 */
async function moveLocalCommentsTo(projectId: string) {
  if (!supabase || localComments.length === 0) return
  const client = supabase
  let left = localComments
  try {
    for (const { comment, replies } of threadsOf(localComments).reverse()) {
      const id = await addComment(
        client,
        projectId,
        comment.nodeId,
        comment.body,
      )
      if (comment.resolved) await setResolved(client, id, true)
      for (const reply of replies) {
        await addComment(client, projectId, reply.nodeId, reply.body, id)
      }
      left = deleteLocalComment(left, comment.id)
    }
  } catch {
    keepLocal = true
    useComments.setState({
      error: "Some comments couldn't be moved to the cloud.",
    })
  }
  setLocal(left)
}

// ---------- Cloud comments ----------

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

/**
 * Shows the comments of another cloud project (null: none). Called by
 * store/presence.ts whenever it joins or leaves a project's channel, since
 * cloud comments exist for exactly those projects.
 */
export function showCommentsOf(projectId: string | null) {
  if (projectId === useComments.getState().projectId) return
  loads++ // ignore any load still on its way
  useComments.setState({ projectId, error: null })
  showWhatever()
  void reloadComments()
}

// ---------- Changes (either kind) ----------

// Runs one change, then reloads and tells the others. Returns whether it
// worked, so a text box is only cleared when the comment was saved.
async function change(
  inCloud: (projectId: string) => Promise<unknown>,
  locally: (comments: ProjectComment[]) => ProjectComment[],
) {
  const { projectId, local } = useComments.getState()
  if (!projectId) {
    if (!local) return false
    setLocal(locally(localComments))
    useComments.setState({ error: null })
    return true
  }
  try {
    await inCloud(projectId)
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
  return change(
    (projectId) =>
      addComment(supabase!, projectId, nodeId, body, parentId ?? null),
    (comments) =>
      addLocalComment(comments, {
        id: createId(),
        nodeId,
        body,
        parentId,
        author: localAuthor(),
        now: new Date().toISOString(),
      }),
  )
}

export function resolveThread(commentId: string, resolved: boolean) {
  return change(
    () => setResolved(supabase!, commentId, resolved),
    (comments) => resolveLocalComment(comments, commentId, resolved),
  )
}

export function removeComment(commentId: string) {
  return change(
    () => deleteComment(supabase!, commentId),
    (comments) => deleteLocalComment(comments, commentId),
  )
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// ---------- Which comments to show ----------

// The local design is open when it isn't a cloud project and no shared
// link is being viewed.
function isLocalDesign(): boolean {
  return !cloud?.state.getState().link && useShareView.getState().view === null
}

// Shows the cloud project's comments, the local design's, or none.
function showWhatever() {
  const { projectId } = useComments.getState()
  const local = projectId === null && isLocalDesign()
  useComments.setState((state) => ({
    local,
    threads: projectId ? state.threads : local ? threadsOf(localComments) : [],
    // The panel closes when there's nothing to comment on.
    open: state.open && (projectId !== null || local),
  }))
}

/**
 * Keeps local comments in step with the open design. Called once, from
 * main.tsx.
 */
export function startComments() {
  together.afterCreate = moveLocalCommentsTo
  cloud?.state.subscribe((now, before) => {
    // Opening a cloud project replaces the local design: its comments go
    // (a newly created project's were carried over just before).
    if (now.link && !before.link) {
      if (keepLocal) keepLocal = false
      else clearLocalComments()
    }
    if (now.link !== before.link) showWhatever()
  })
  useShareView.subscribe(showWhatever)
  showWhatever()
}
