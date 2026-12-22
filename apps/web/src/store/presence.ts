import { create } from 'zustand'
import { COMMENTS_EVENT } from '../cloud/comments.ts'
import { CHANGES_EVENT, readSaved, SAVED_EVENT } from '../cloud/edits.ts'
import { ACCESS_EVENT, readAccessNote } from '../cloud/members.ts'
import {
  latestOnly,
  MAX_SELECTION,
  POINTER_EVENT,
  type PointerNote,
  readPointer,
  samePointer,
} from '../cloud/pointers.ts'
import {
  joinProjectChannel,
  type Person,
  type ProjectChannel,
} from '../cloud/presence.ts'
import { supabase } from '../lib/supabase.ts'
import { useAuthStore } from './authStore.ts'
import { cloud, together } from './cloud.ts'
import { commentsLink, reloadComments, showCommentsOf } from './comments.ts'
import { useDocumentStore } from './documentStore.ts'
import { createLiveEdits, HELLO_EVENT } from './liveEdits.ts'
import { useShareView } from './shareView.ts'
import { useViewStore } from './viewStore.ts'

// Who has the open project open (editor/topbar/People.tsx), and where
// their pointers and selections are (editor/canvas/RemotePointers.tsx).
// Both come from the project's live channel (cloud/presence.ts); this file
// decides when to be on a channel and which one, and sends your own
// pointer and selection to it. The same channel carries everyone's edits
// (store/liveEdits.ts), a note after each save, and a note when comments
// change (store/comments.ts).

interface PresenceState {
  people: Person[]
  /** Each other person's latest pointer and selection, by their user id. */
  pointers: Record<string, PointerNote>
}

export const usePresence = create<PresenceState>()(() => ({
  people: [],
  pointers: {},
}))

/**
 * How often your pointer is sent at most. Ten times a second looks smooth
 * (the canvas glides between positions) and stays well inside Realtime's
 * limit on messages per second, even with several people moving.
 */
export const POINTER_EVERY_MS = 100

// Where your pointer is (null: not over the canvas or the graph), and
// which side of the editor that position belongs to: game pixels on the
// Design canvas, the graph's own coordinates on the Logic side. Set by
// the canvas and the graph through reportPointer.
let myPointer: { x: number; y: number; side: PointerNote['side'] } | null = null
// Sends your pointer and selection if they changed. Does nothing until
// startPresence has run and a channel is joined.
let announce: (force?: boolean) => void = () => {}

// Sends a message on the joined channel, if any. Set by startPresence.
let sendToProject: (event: string, payload: unknown) => void = () => {}

/**
 * Called by the Share dialog after the owner removes someone: tells that
 * person's editor, if it has the project open, so it closes the project
 * now instead of finding out at its next save.
 */
export function tellRemoved(userId: string) {
  sendToProject(ACCESS_EVENT, { userId })
}

/**
 * Called by the canvas (and the logic graph, with side 'logic') as your
 * pointer moves over it, or leaves (null). A side only clears its own
 * pointer: the canvas closing must not wipe the graph's, or the reverse.
 */
export function reportPointer(
  at: { x: number; y: number } | null,
  side: PointerNote['side'] = 'design',
) {
  if (at) myPointer = { ...at, side }
  else if (myPointer?.side === side) myPointer = null
  else return
  announce()
}

/**
 * Which project's channel to be on, if any: the open design must be a
 * cloud project, opened by the account that's signed in now, and not
 * hidden behind a shared link being viewed.
 */
export function presenceTarget(
  link: { projectId: string; userId: string } | null,
  accountId: string | null,
  viewingShared: boolean,
): string | null {
  if (!link || !accountId || viewingShared) return null
  return link.userId === accountId ? link.projectId : null
}

/**
 * The other people's pointers after the list of people changed: anyone
 * who left is dropped.
 */
export function pointersOf(
  pointers: Record<string, PointerNote>,
  people: Person[],
): Record<string, PointerNote> {
  const here = new Set(people.map((person) => person.userId))
  return Object.fromEntries(
    Object.entries(pointers).filter(([userId]) => here.has(userId)),
  )
}

/**
 * Starts keeping all of that up to date. Called once, from main.tsx. It
 * re-checks whenever the open project, the sign-in or a shared link
 * changes, leaving the old channel before joining the new one.
 */
export function startPresence() {
  const client = supabase
  if (!client || !cloud) return
  const sync = cloud

  let joined: string | null = null
  let channel: ProjectChannel | null = null
  let lastSent: PointerNote | null = null
  const sender = latestOnly<PointerNote>(
    (note) => void channel?.send(POINTER_EVENT, note),
    POINTER_EVERY_MS,
  )

  // Your edits go out on the channel, and the others' come in from it.
  const edits = createLiveEdits({
    documents: useDocumentStore,
    send: (event, payload) =>
      channel?.send(event, payload) ?? Promise.resolve(false),
    // Catching up after joining or a dropped connection: the saved project
    // is loaded again (store/liveEdits.ts).
    loadSaved: () => sync.loadSaved(),
    hasUnsaved: () => sync.state.getState().link?.dirty === true,
    onCaughtUp: (updatedAt, unsaved) => sync.caughtUp(updatedAt, unsaved),
  })
  // After you save, the others are told the save's time, so their next
  // save follows yours instead of being refused (cloudSync's adoptSave).
  together.afterSave = (projectId, updatedAt, saved) => {
    if (projectId !== joined) return
    edits.saved(saved)
    void channel?.send(SAVED_EVENT, { updatedAt })
  }
  together.isLive = edits.isLive
  sendToProject = (event, payload) => void channel?.send(event, payload)
  commentsLink.announce = () => sendToProject(COMMENTS_EVENT, {})

  // Your pointer and selection, as the others should see them now.
  announce = (force = false) => {
    const userId = useAuthStore.getState().account?.id
    if (!channel || !userId) return
    const view = useViewStore.getState()
    const note: PointerNote = {
      userId,
      // Only a position on the side that's showing now.
      at:
        myPointer && myPointer.side === view.mode
          ? { x: Math.round(myPointer.x), y: Math.round(myPointer.y) }
          : null,
      side: view.mode,
      device: view.device,
      selection: useDocumentStore.getState().selection.slice(0, MAX_SELECTION),
    }
    if (!force && lastSent && samePointer(lastSent, note)) return
    lastSent = note
    sender.push(note)
  }

  const check = () => {
    const account = useAuthStore.getState().account
    const target = presenceTarget(
      sync.state.getState().link,
      account?.id ?? null,
      useShareView.getState().view !== null,
    )
    if (target === joined) return
    edits.stop()
    channel?.leave()
    channel = null
    sender.cancel()
    lastSent = null
    joined = target
    usePresence.setState({ people: [], pointers: {} })
    // Comments come with the channel: same project, same people.
    showCommentsOf(target && account ? target : null)
    if (!target || !account) return
    const me = account.id
    channel = joinProjectChannel(
      client,
      target,
      { userId: me, name: account.name, avatarUrl: account.avatarUrl },
      {
        onPeople(people) {
          // A late answer from a channel that's been left is ignored.
          if (joined !== target) return
          const before = new Set(
            usePresence.getState().people.map((person) => person.userId),
          )
          const arrived = people.some(
            (person) => person.userId !== me && !before.has(person.userId),
          )
          usePresence.setState((state) => ({
            people,
            pointers: pointersOf(state.pointers, people),
          }))
          // Someone new can't have heard where you are: tell them, even
          // if nothing changed since the last message.
          if (arrived) announce(true)
        },
        onConnected(connected) {
          if (joined !== target) return
          // Edits are only sent and applied while connected. After a
          // dropped connection, start catches up on what was missed.
          if (connected) {
            edits.start()
            // Comment notes sent while away were missed: load them again.
            void reloadComments()
          } else edits.pause()
        },
        onMessage(event, payload) {
          if (joined !== target) return
          if (event === CHANGES_EVENT) return edits.receive(payload)
          // Someone joined: they're sent your unsaved edits once more.
          if (event === HELLO_EVENT) return edits.sendUnsaved()
          if (event === COMMENTS_EVENT) return void reloadComments()
          if (event === ACCESS_EVENT) {
            // The owner removed someone. If it's you, ask the database:
            // when it agrees, the design is unlinked and the channel left
            // (see cloudSync's checkAccess).
            if (readAccessNote(payload)?.userId === me) void sync.checkAccess()
            return
          }
          if (event === SAVED_EVENT) {
            const saved = readSaved(payload)
            if (saved) sync.adoptSave(target, saved.updatedAt)
            return
          }
          if (event !== POINTER_EVENT) return
          const note = readPointer(payload)
          if (!note || note.userId === me) return
          usePresence.setState((state) => ({
            pointers: { ...state.pointers, [note.userId]: note },
          }))
        },
      },
    )
  }

  sync.state.subscribe(check)
  useAuthStore.subscribe(check)
  useShareView.subscribe(check)
  check()

  // Selecting something, or switching device or side, changes what the
  // others should see.
  useDocumentStore.subscribe((now, before) => {
    if (now.selection !== before.selection) announce()
  })
  useViewStore.subscribe((now, before) => {
    if (now.device !== before.device || now.mode !== before.mode) announce()
  })
}
