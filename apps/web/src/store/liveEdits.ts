import { CHANGES_EVENT, createAssembler, toParts } from '../cloud/edits.ts'
import { createId } from '../lib/ids.ts'
import {
  applyChecked,
  type Change,
  diffDocuments,
  inPlaceOf,
  readChanges,
} from '../model/changes.ts'
import type { UiDocument } from '../model/types.ts'
import type { DocumentStore } from './documentStore.ts'

// Live edits: while you're on a project's channel with other people, each
// edit you make is sent to them as a list of small changes, and theirs are
// applied to your document as they arrive.
//
// Sending: `known` is the document as the others know it. Compare it with
// the document now (model/changes.ts works out the changes), send the
// difference, and `known` is the document now. A change from someone else
// is applied to both at once, so it's never sent back to them.
//
// Catching up: messages are only passed along while you're connected, so
// after joining, or after the connection dropped and came back, you may
// have missed some. Then the saved project is loaded again and becomes the
// design, with your own unsaved edits put back on top. Two documents make
// that possible: `mineSince` (the difference to the design is your edits
// that aren't saved yet) and `confirmed` (the difference is what the
// others may not have received from you, which is sent again).
//
// Ties: two people changing the same property at the same moment must end
// up with the same value. Every list of changes carries a stamp: a counter
// that each browser raises past the highest it has seen, plus the sender's
// id to break a draw. The change with the higher stamp wins in every
// browser, whichever order the messages arrive in.
//
// No React and no Supabase in here: the document store, the way to send a
// message and the way to load the saved project are handed in, so tests
// can use fakes (liveEdits.test.ts).

/** The name of the message a browser sends when it joins or rejoins. */
export const HELLO_EVENT = 'hello'

export interface LiveEditsOptions {
  documents: DocumentStore
  /**
   * Sends one message to everyone else on the channel. The promise says
   * whether the server received it.
   */
  send: (event: string, payload: unknown) => Promise<boolean>
  /**
   * Loads the saved project, for catching up. null when it can't be loaded
   * right now. Without this, nothing is ever caught up on.
   */
  loadSaved?: () => Promise<{ document: UiDocument; updatedAt: string } | null>
  /**
   * Whether the design has edits that aren't saved to the cloud yet, asked
   * once when the project's channel is first joined.
   */
  hasUnsaved?: () => boolean
  /**
   * Called after catching up: the saved project's time, and whether edits
   * of yours were put back on top of it (so they still need saving).
   */
  onCaughtUp?: (updatedAt: string, unsaved: boolean) => void
  /** How often changes are sent at most. */
  everyMs?: number
  /** The most characters in one message (see cloud/edits.ts). */
  partSize?: number
  /** This browser tab's id, for breaking ties. */
  clientId?: string
}

/**
 * How often your changes are sent at most. A drag changes the document
 * many times a second; ten messages a second still looks smooth and stays
 * inside Realtime's limit on messages.
 */
export const CHANGES_EVERY_MS = 100

/** Who sent a list of changes and when: [counter, sender's id]. */
type Stamp = [number, string]
type Batch = { stamp: Stamp; changes: Change[] }

const laterThan = (a: Stamp, b: Stamp) =>
  a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])

export type LiveEdits = ReturnType<typeof createLiveEdits>

export function createLiveEdits({
  documents,
  send,
  loadSaved,
  hasUnsaved = () => false,
  onCaughtUp,
  everyMs = CHANGES_EVERY_MS,
  partSize,
  clientId = createId(),
}: LiveEditsOptions) {
  // off: not connected. catching: connected, loading the saved project
  // (what arrives is kept for after). live: sending and applying.
  let mode: 'off' | 'catching' | 'live' = 'off'
  // The document as the others know it (while live).
  let known: UiDocument | null = null
  // The document as of the last message the server received, plus what
  // the others sent. Kept while the connection is down: the difference to
  // the document then is your edits that reached nobody.
  let confirmed: UiDocument | null = null
  // The document as you last saved it, plus what the others sent since:
  // the difference to the document now is your own unsaved edits. null
  // when that isn't known (the design had unsaved edits when it was opened).
  let mineSince: UiDocument | null = null
  let first = true // not connected yet since the project was opened
  let waiting: Batch[] = [] // received while catching up
  let run = 0 // goes up at every connect and disconnect
  let timer: ReturnType<typeof setTimeout> | undefined
  let sentAt = -Infinity // when changes last went out
  let applying = false // a change from someone else is being applied
  let clock = 0 // the counter of the newest stamp seen or made
  // The stamp of the last change to each address (its path, joined).
  const stamps = new Map<string, Stamp>()
  const assembler = createAssembler()

  const current = () => documents.getState().document

  // `document` with the changes, or as it was if they don't fit it.
  function withChanges(document: UiDocument, changes: Change[]) {
    try {
      return applyChecked(document, changes)
    } catch {
      return document
    }
  }

  // Sends a list of changes, stamped, cut into messages that fit. The
  // promise says whether the server received every part.
  function sendBatch(changes: Change[]): Promise<boolean> {
    const stamp: Stamp = [++clock, clientId]
    for (const change of changes) stamps.set(change.path.join('/'), stamp)
    const text = JSON.stringify({ stamp, changes })
    const parts = toParts(text, createId(), partSize)
    return Promise.all(parts.map((part) => send(CHANGES_EVENT, part))).then(
      (results) => results.every(Boolean),
      () => false,
    )
  }

  // Sends what changed since the others last heard from you.
  function flush() {
    clearTimeout(timer)
    timer = undefined
    if (mode !== 'live' || known === null) return
    const document = current()
    const changes = diffDocuments(known, document)
    known = document
    if (changes.length === 0) return
    sentAt = Date.now()
    const during = run
    void sendBatch(changes).then((received) => {
      if (run !== during) return // disconnected since
      if (received) confirmed = confirmed && withChanges(confirmed, changes)
      // Not received: the connection is failing. Catch up, which sends
      // these again.
      else connect()
    })
  }

  // After each edit of yours: send it now, or once the wait since the last
  // message is over (edits during the wait go out together).
  const unsubscribe = documents.subscribe((now, before) => {
    if (mode !== 'live' || applying) return
    if (now.document === before.document || timer !== undefined) return
    const wait = sentAt + everyMs - Date.now()
    if (wait <= 0) flush()
    else timer = setTimeout(flush, wait)
  })

  // The changes of a received list that still count: one is dropped when
  // a change with a later stamp was already made to the same address.
  function stillCounting({ stamp, changes }: Batch): Change[] {
    clock = Math.max(clock, stamp[0])
    return changes.filter((change) => {
      const key = change.path.join('/')
      const last = stamps.get(key)
      if (last && laterThan(last, stamp)) return false
      stamps.set(key, stamp)
      return true
    })
  }

  // Swaps in a document that holds other people's changes.
  function show(next: UiDocument, changes?: Change[]) {
    applying = true
    try {
      documents.getState().applyRemote(next, changes)
    } finally {
      applying = false
    }
  }

  // Applies a list of changes from someone else to your document.
  function apply(batch: Batch) {
    // Your own unsent edits go out first (and get their stamp), so `known`
    // is the document now and their changes can go into both at once.
    flush()
    const changes = stillCounting(batch)
    if (changes.length === 0) return
    let next: UiDocument
    try {
      next = applyChecked(current(), changes)
    } catch (error) {
      // The result wouldn't be a sound document: none of it is used.
      console.warn('Udimo: ignored changes that don’t fit the design.', error)
      return
    }
    show(next, changes)
    known = current()
    if (confirmed) confirmed = withChanges(confirmed, changes)
    if (mineSince) mineSince = withChanges(mineSince, changes)
  }

  /** Takes a message from the channel that may hold part of some changes. */
  function receive(payload: unknown) {
    if (mode === 'off') return
    const text = assembler.add(payload)
    if (text === null) return // not the last part yet (or not a part)
    const batch = readBatch(text)
    if (!batch) return
    if (mode === 'catching') waiting.push(batch)
    else apply(batch)
  }

  // Connected (or connected again): catch up, then go live.
  function connect() {
    const during = ++run
    clearTimeout(timer)
    timer = undefined
    waiting = []
    // From here on, what arrives is kept until the catching up is done.
    mode = 'catching'
    // Ask the others for their unsaved edits (see sendUnsaved).
    void send(HELLO_EVENT, {})
    if (first) {
      first = false
      // A design just opened from the cloud is the saved project. One that
      // already has unsaved edits (left from an earlier visit) isn't, and
      // which edits those are can't be told: it's left to the next save.
      mineSince = hasUnsaved() ? null : current()
    }
    // Your unsaved edits are counted from here; without it, they couldn't
    // be put back on top of the saved project, so it isn't loaded.
    const base = mineSince
    if (!loadSaved || base === null) return goLive(confirmed ?? current())
    loadSaved()
      .catch(() => null)
      .then((saved) => {
        if (run !== during) return // disconnected (or left) since
        // Couldn't load: carry on from where the others last heard of you.
        if (!saved) return goLive(confirmed ?? base)
        // The saved project, plus what arrived while it loaded...
        let theirs = saved.document
        for (const batch of waiting) {
          theirs = withChanges(theirs, stillCounting(batch))
        }
        waiting = []
        // ...plus your own unsaved edits.
        const now = current()
        const mine = diffDocuments(base, now)
        const next = inPlaceOf(
          now,
          mine.length > 0 ? withChanges(theirs, mine) : theirs,
        )
        // (The difference is passed along so a drag under way still
        // undoes as only your part.)
        show(next, diffDocuments(now, next))
        mode = 'live'
        mineSince = theirs
        // Everything that differs from what the others last had from you
        // is sent: your edits that never arrived among it.
        known = confirmed ?? theirs
        confirmed = known
        onCaughtUp?.(saved.updatedAt, mine.length > 0)
        flush()
      })
  }

  // Starts sending and applying, with `base` as what the others know.
  function goLive(base: UiDocument) {
    mode = 'live'
    known = base
    confirmed = base
    const late = waiting
    waiting = []
    for (const batch of late) apply(batch)
    flush()
  }

  // No longer connected: nothing is sent or applied.
  function disconnect() {
    run++
    clearTimeout(timer)
    timer = undefined
    mode = 'off'
    known = null
    waiting = []
    assembler.clear()
  }

  return {
    /** The channel connected: catch up, then send and receive edits. */
    start: connect,
    /** The connection dropped: edits wait until it's back. */
    pause: disconnect,
    /** Left the project's channel for good. */
    stop() {
      disconnect()
      confirmed = null
      mineSince = null
      first = true
      stamps.clear()
    },
    /** You saved `document` to the cloud: your edits up to it are safe. */
    saved(document: UiDocument) {
      if (!first) mineSince = document
    },
    receive,
    /**
     * Someone joined (their "hello"): send your edits that aren't saved
     * yet once more. The saved project they load can't hold those.
     */
    sendUnsaved() {
      if (mode !== 'live' || !mineSince) return
      flush()
      const changes = diffDocuments(mineSince, current())
      if (changes.length > 0) void sendBatch(changes)
    },
    /** True while edits are being sent and received. */
    isLive: () => mode === 'live',
    /** Sends anything still waiting, now. */
    flush,
    /** Stops listening to the document store; for tests. */
    destroy() {
      disconnect()
      unsubscribe()
    },
  }
}

// A received list of changes with its stamp, checked, or null.
function readBatch(text: string): Batch | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null) return null
  const { stamp, changes } = data as Record<string, unknown>
  if (!Array.isArray(stamp) || stamp.length !== 2) return null
  const [counter, sender] = stamp as unknown[]
  if (typeof counter !== 'number' || !Number.isSafeInteger(counter)) return null
  if (counter < 0 || typeof sender !== 'string' || sender.length > 64) {
    return null
  }
  const read = readChanges(changes)
  return read ? { stamp: [counter, sender], changes: read } : null
}
