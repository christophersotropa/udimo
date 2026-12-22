// Live pointers: where each person's pointer is on the canvas and what they
// have selected, sent to the others on the project's channel
// (cloud/presence.ts) many times a second. Plain TypeScript, no React.
//
// Nothing here is saved anywhere: a message is passed along and forgotten.

/** The name of the message on the channel. */
export const POINTER_EVENT = 'pointer'

/** What one person sends about themselves. */
export interface PointerNote {
  userId: string
  /**
   * Where their pointer is: on the Design side, in game pixels on the
   * device screen they're looking at; on the Logic side, in the graph's
   * own coordinates. null when it isn't over the canvas or the graph.
   */
  at: { x: number; y: number } | null
  /** Which side of the editor they're on. */
  side: 'design' | 'logic'
  /** Which device screen they're on (pc, tablet or phone). */
  device: string
  /** The ids of the elements they have selected. */
  selection: string[]
}

// Limits on what's accepted from (and sent to) other browsers.
export const MAX_SELECTION = 100
const MAX_ID_LENGTH = 64
const MAX_COORDINATE = 100_000

/**
 * A received message, checked. It comes from someone else's browser, so
 * nothing in it is trusted: the wrong shape gives null, numbers must be
 * ordinary ones, and the selection is cut to a sensible length.
 */
export function readPointer(payload: unknown): PointerNote | null {
  if (!isRecord(payload)) return null
  const { userId, at, side, device, selection } = payload
  if (typeof userId !== 'string' || userId === '') return null
  if (typeof device !== 'string' || device.length > MAX_ID_LENGTH) return null
  if (!Array.isArray(selection)) return null
  return {
    userId,
    at: readPoint(at),
    // Anything else (a tab on an older version sends none) means Design.
    side: side === 'logic' ? 'logic' : 'design',
    device,
    selection: selection
      .filter(
        (id): id is string =>
          typeof id === 'string' && id.length <= MAX_ID_LENGTH,
      )
      .slice(0, MAX_SELECTION),
  }
}

function readPoint(at: unknown): { x: number; y: number } | null {
  if (!isRecord(at)) return null
  const { x, y } = at
  if (typeof x !== 'number' || typeof y !== 'number') return null
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  if (Math.abs(x) > MAX_COORDINATE || Math.abs(y) > MAX_COORDINATE) return null
  return { x, y }
}

/** True when two notes would look the same to the people receiving them. */
export function samePointer(a: PointerNote, b: PointerNote): boolean {
  return (
    a.userId === b.userId &&
    a.side === b.side &&
    a.device === b.device &&
    a.at?.x === b.at?.x &&
    a.at?.y === b.at?.y &&
    a.selection.length === b.selection.length &&
    a.selection.every((id, index) => id === b.selection[index])
  )
}

/**
 * Sends the newest value at most once every `everyMs`. The first call goes
 * out straight away; calls during the wait replace each other, and the last
 * one goes out when the wait ends. A pointer moves far more often than
 * anyone needs to hear about, and Realtime limits messages per second.
 */
export function latestOnly<T>(send: (value: T) => void, everyMs: number) {
  let waiting: ReturnType<typeof setTimeout> | undefined
  let next: { value: T } | null = null

  function open() {
    waiting = undefined
    if (!next) return
    const { value } = next
    next = null
    send(value)
    waiting = setTimeout(open, everyMs)
  }

  return {
    push(value: T) {
      next = { value }
      if (waiting === undefined) open()
    },
    /** Drops anything waiting; for leaving the channel. */
    cancel() {
      clearTimeout(waiting)
      waiting = undefined
      next = null
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
