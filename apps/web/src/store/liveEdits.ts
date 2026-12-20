import { CHANGES_EVENT, createAssembler, toParts } from '../cloud/edits.ts'
import { createId } from '../lib/ids.ts'
import {
  applyChecked,
  type Change,
  diffDocuments,
  readChanges,
} from '../model/changes.ts'
import type { UiDocument } from '../model/types.ts'
import type { DocumentStore } from './documentStore.ts'

// Live edits: while you're on a project's channel with other people, each
// edit you make is sent to them as a list of small changes, and theirs are
// applied to your document as they arrive.
//
// How it stays simple: `known` is the document as the others know it. To
// send, compare it with the document now (model/changes.ts works out the
// changes) and send the difference; then `known` is the document now. A
// change from someone else is applied to both at once, so it's never sent
// back to them.
//
// No React and no Supabase in here: the document store and the way to
// send a message are handed in, so tests can use fakes (liveEdits.test.ts).

export interface LiveEditsOptions {
  documents: DocumentStore
  /** Sends one message to everyone else on the channel. */
  send: (event: string, payload: unknown) => void
  /** How often changes are sent at most. */
  everyMs?: number
  /** The most characters in one message (see cloud/edits.ts). */
  partSize?: number
}

/**
 * How often your changes are sent at most. A drag changes the document
 * many times a second; ten messages a second still looks smooth and stays
 * inside Realtime's limit on messages.
 */
export const CHANGES_EVERY_MS = 100

export type LiveEdits = ReturnType<typeof createLiveEdits>

export function createLiveEdits({
  documents,
  send,
  everyMs = CHANGES_EVERY_MS,
  partSize,
}: LiveEditsOptions) {
  // The document as the others know it; null while not on a channel.
  let known: UiDocument | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let sentAt = -Infinity // when changes last went out
  let applying = false // a change from someone else is being applied
  const assembler = createAssembler()

  // Sends what changed since the others last heard from you.
  function flush() {
    clearTimeout(timer)
    timer = undefined
    if (known === null) return
    const document = documents.getState().document
    const changes = diffDocuments(known, document)
    known = document
    if (changes.length === 0) return
    sentAt = Date.now()
    // Written out as text and cut into messages that fit.
    const parts = toParts(JSON.stringify(changes), createId(), partSize)
    for (const part of parts) send(CHANGES_EVENT, part)
  }

  // After each edit of yours: send it now, or once the wait since the last
  // message is over (edits during the wait go out together).
  const unsubscribe = documents.subscribe((now, before) => {
    if (known === null || applying) return
    if (now.document === before.document || timer !== undefined) return
    const wait = sentAt + everyMs - Date.now()
    if (wait <= 0) flush()
    else timer = setTimeout(flush, wait)
  })

  /** Takes a message from the channel that may hold part of some changes. */
  function receive(payload: unknown) {
    if (known === null) return
    const text = assembler.add(payload)
    if (text === null) return // not the last part yet (or not a part)
    let changes: Change[] | null = null
    try {
      changes = readChanges(JSON.parse(text))
    } catch {
      // Not JSON: dropped below.
    }
    if (!changes) return
    // Your own unsent edits go out first, so `known` is the document now
    // and their changes can be applied to both in one go.
    flush()
    const document = documents.getState().document
    let next: UiDocument
    try {
      next = applyChecked(document, changes)
    } catch (error) {
      // The result wouldn't be a sound document: none of it is used.
      console.warn('Udimo: ignored changes that don’t fit the design.', error)
      return
    }
    applying = true
    try {
      documents.getState().applyRemote(next)
    } finally {
      applying = false
    }
    known = documents.getState().document
  }

  return {
    /** Joined a channel: from now on, edits are sent and received. */
    start() {
      known = documents.getState().document
      sentAt = -Infinity
    },
    /** Left the channel: nothing is sent or applied any more. */
    stop() {
      clearTimeout(timer)
      timer = undefined
      known = null
      assembler.clear()
    },
    receive,
    /** Sends anything still waiting, now. */
    flush,
    /** Stops listening to the document store; for tests. */
    destroy() {
      clearTimeout(timer)
      unsubscribe()
    },
  }
}
