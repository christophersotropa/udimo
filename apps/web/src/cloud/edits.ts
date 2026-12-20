// Live edits on the wire: how a list of changes (model/changes.ts) travels
// over a project's channel (cloud/presence.ts), and the short note sent
// after a save. Plain TypeScript, no React.
//
// Realtime limits how big one message may be, and a single change can be
// bigger than that (a preview picture is the picture's bytes written out
// as text). So a list of changes is written out as one text and cut into
// parts; the other side puts the parts back together.

/** The name of a message carrying a part of a list of changes. */
export const CHANGES_EVENT = 'changes'
/** The name of the message sent after saving the project. */
export const SAVED_EVENT = 'saved'

/** One part of a text that was cut up to fit Realtime's message size. */
export interface Part {
  /** Which text this is a part of (a random id). */
  batch: string
  /** Its place among the parts, from 0. */
  index: number
  /** How many parts there are. */
  count: number
  text: string
}

/**
 * The most characters in one part. Realtime's smallest limit is 256 KB a
 * message, and a character can take up to three bytes, so this leaves room.
 */
export const PART_SIZE = 60_000
// Limits on what's accepted from other browsers: at most 16 MB a text
// (a project's pictures all at once), and a few texts under way at a time.
const MAX_PARTS = 280
const MAX_BATCHES = 8

/** Cuts a text into parts of at most `size` characters. */
export function toParts(text: string, batch: string, size = PART_SIZE): Part[] {
  const count = Math.max(1, Math.ceil(text.length / size))
  return Array.from({ length: count }, (_, index) => ({
    batch,
    index,
    count,
    text: text.slice(index * size, (index + 1) * size),
  }))
}

/**
 * Puts received parts back together. `add` takes each message as it
 * arrives and returns the whole text once its last part is in, otherwise
 * null. Parts come from someone else's browser, so the wrong shape, a part
 * out of turn or too many of them is dropped, with the rest of its text.
 */
export function createAssembler() {
  // The parts so far of each text under way (a Map keeps the order they
  // were started in, oldest first).
  const pending = new Map<string, string[]>()
  return {
    add(payload: unknown): string | null {
      const part = readPart(payload)
      if (!part) return null
      const texts = pending.get(part.batch) ?? []
      // Parts arrive in the order they were sent. Anything else means one
      // went missing: give up on this text.
      if (part.index !== texts.length) {
        pending.delete(part.batch)
        return null
      }
      texts.push(part.text)
      if (texts.length === part.count) {
        pending.delete(part.batch)
        return texts.join('')
      }
      pending.set(part.batch, texts)
      // Never hold on to more than a few unfinished texts.
      if (pending.size > MAX_BATCHES) {
        pending.delete(pending.keys().next().value!)
      }
      return null
    },
    /** Forgets unfinished texts; for leaving the channel. */
    clear() {
      pending.clear()
    },
  }
}

function readPart(payload: unknown): Part | null {
  if (typeof payload !== 'object' || payload === null) return null
  const { batch, index, count, text } = payload as Record<string, unknown>
  if (typeof batch !== 'string' || batch === '' || batch.length > 64)
    return null
  if (typeof text !== 'string' || text.length > PART_SIZE) return null
  if (!Number.isInteger(count) || !Number.isInteger(index)) return null
  const [i, n] = [index as number, count as number]
  if (n < 1 || n > MAX_PARTS || i < 0 || i >= n) return null
  return { batch, index: i, count: n, text }
}

/**
 * The note sent after saving: the time the database gave the save. The
 * others take it as the time their own next save must match (see
 * adoptSave in store/cloudSync.ts). null if the payload isn't one.
 */
export function readSaved(payload: unknown): { updatedAt: string } | null {
  if (typeof payload !== 'object' || payload === null) return null
  const { updatedAt } = payload as Record<string, unknown>
  if (typeof updatedAt !== 'string' || updatedAt.length > 64) return null
  if (Number.isNaN(Date.parse(updatedAt))) return null
  return { updatedAt }
}
