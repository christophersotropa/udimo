import type { SupabaseClient } from '@supabase/supabase-js'
import { safePicture } from './members.ts'

// Who's here: the people who have a cloud project open right now.
//
// Each project has a live channel (Supabase Realtime), private to its owner
// and editors: the database decides who may join (see the
// add_project_presence migration). Everyone on it "tracks" a small note
// about themselves, and Realtime keeps every browser's list in step as
// people come and go. That feature is called Presence. Nothing is saved:
// when you close the project, you're gone from the list.
//
// The same channel carries what people send each other while working
// (cloud/pointers.ts).
//
// Plain TypeScript, no React. `joinProjectChannel` is handed the Supabase client,
// so tests can give it a pretend one (presence.test.ts).

/** Someone with the project open. */
export interface Person {
  userId: string
  name: string
  avatarUrl: string | null
  /** Their colour, the same in everyone's browser (see personColor). */
  color: string
}

/** What each person announces about themselves. */
export interface PresenceNote {
  userId: string
  name: string
  avatarUrl: string | null
  /** When they opened the project (milliseconds), to keep a steady order. */
  joinedAt: number
}

/** The name of a project's channel. The database rule expects this shape. */
export function projectTopic(projectId: string): string {
  return `project:${projectId}`
}

// Eight colours that are easy to tell apart on the editor's dark panels.
// None is the accent blue (that's your own selection) or the warning yellow.
export const PERSON_COLORS = [
  '#f2777a',
  '#f99157',
  '#e6c34a',
  '#7ccf8a',
  '#4fc4c4',
  '#b48ef0',
  '#f08ed0',
  '#a3be8c',
] as const

/**
 * A person's colour, worked out from their id, so every browser gives the
 * same person the same colour without anyone having to agree on it.
 */
export function personColor(userId: string): string {
  // A small hash: mixes every character of the id into one number.
  let hash = 0
  for (let index = 0; index < userId.length; index++) {
    hash = (hash * 31 + userId.charCodeAt(index)) >>> 0
  }
  return PERSON_COLORS[hash % PERSON_COLORS.length]
}

const MAX_NAME_LENGTH = 60

/**
 * The people in a channel, from Realtime's presence state: an object with
 * one entry per connection, each holding the notes that connection tracked.
 *
 * The notes come from other people's browsers, so nothing in them is
 * trusted: anything of the wrong shape is skipped, names are cut short and
 * pictures must be plain https. Someone with the project open in two tabs
 * is listed once. The order is who arrived first.
 */
export function peopleFrom(state: unknown): Person[] {
  if (!isRecord(state)) return []
  const found = new Map<string, PresenceNote>()
  for (const notes of Object.values(state)) {
    if (!Array.isArray(notes)) continue
    for (const note of notes) {
      const read = readNote(note)
      if (!read) continue
      const before = found.get(read.userId)
      if (!before || read.joinedAt < before.joinedAt) {
        found.set(read.userId, read)
      }
    }
  }
  return [...found.values()]
    .sort((a, b) => a.joinedAt - b.joinedAt || a.userId.localeCompare(b.userId))
    .map((note) => ({
      userId: note.userId,
      name: note.name,
      avatarUrl: note.avatarUrl,
      color: personColor(note.userId),
    }))
}

function readNote(note: unknown): PresenceNote | null {
  if (!isRecord(note)) return null
  if (typeof note.userId !== 'string' || note.userId === '') return null
  const name = typeof note.name === 'string' ? note.name.trim() : ''
  return {
    userId: note.userId,
    name: name === '' ? 'Someone' : name.slice(0, MAX_NAME_LENGTH),
    avatarUrl: safePicture(note.avatarUrl),
    joinedAt:
      typeof note.joinedAt === 'number' && Number.isFinite(note.joinedAt)
        ? note.joinedAt
        : 0,
  }
}

/** The parts of the Supabase client this needs. */
export type PresenceClient = Pick<SupabaseClient, 'channel' | 'removeChannel'>

/** A project's channel, once joined. */
export interface ProjectChannel {
  /**
   * Sends a message to everyone else on the channel (Realtime's Broadcast:
   * passed along, not stored). Dropped while the channel isn't connected.
   * The promise says whether the server received it.
   */
  send: (event: string, payload: unknown) => Promise<boolean>
  /** Leaves the channel. */
  leave: () => void
}

/**
 * Joins a project's channel and announces `me` on it.
 *
 * `onPeople` is called with everyone there (you included) each time the
 * list changes. `onMessage` is called with each message someone else sends
 * (you don't receive your own). `onConnected` is called when messages can
 * be sent, and again when they no longer can.
 *
 * If the connection drops, Realtime reconnects and joins again by itself,
 * and you're announced again. If the database refuses (you're not in the
 * project), the list just stays empty.
 */
export function joinProjectChannel(
  client: PresenceClient,
  projectId: string,
  me: Omit<PresenceNote, 'joinedAt'>,
  handlers: {
    onPeople: (people: Person[]) => void
    onMessage?: (event: string, payload: unknown) => void
    /** Called when the channel connects (true) or loses its connection. */
    onConnected?: (connected: boolean) => void
  },
  now: () => number = Date.now,
): ProjectChannel {
  const joinedAt = now()
  let connected = false
  const channel = client.channel(projectTopic(projectId), {
    // private: the database checks you may join. key: your entry in the
    // presence state, so two tabs of yours share one.
    // ack: the server confirms each message it receives.
    config: {
      private: true,
      presence: { key: me.userId },
      broadcast: { ack: true },
    },
  })
  channel
    // "sync" fires whenever the list is up to date again: after joining,
    // and after anyone arrives or leaves.
    .on('presence', { event: 'sync' }, () => {
      handlers.onPeople(peopleFrom(channel.presenceState()))
    })
    // Every broadcast message, whatever its name.
    .on('broadcast', { event: '*' }, (message) => {
      handlers.onMessage?.(message.event, message.payload)
    })
    .subscribe((status) => {
      const was = connected
      connected = status === 'SUBSCRIBED'
      if (connected !== was) handlers.onConnected?.(connected)
      // Joined (or joined again after a reconnect): say who you are.
      if (connected) void channel.track({ ...me, joinedAt })
    })
  return {
    send(event, payload) {
      // Not connected: skip it. (The library would otherwise fall back to
      // a slower web request for each message.)
      if (!connected) return Promise.resolve(false)
      return channel.send({ type: 'broadcast', event, payload }).then(
        (answer) => answer === 'ok',
        () => false,
      )
    },
    leave() {
      connected = false
      void client.removeChannel(channel)
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
