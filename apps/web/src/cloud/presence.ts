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
// Plain TypeScript, no React. `joinPresence` is handed the Supabase client,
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

/**
 * Joins a project's channel and announces `me` on it. `onChange` is called
 * with everyone there (you included) each time the list changes. Returns a
 * function that leaves the channel.
 *
 * If the connection drops, Realtime reconnects and joins again by itself,
 * and you're announced again. If the database refuses (you're not in the
 * project), the list just stays empty.
 */
export function joinPresence(
  client: PresenceClient,
  projectId: string,
  me: Omit<PresenceNote, 'joinedAt'>,
  onChange: (people: Person[]) => void,
  now: () => number = Date.now,
): () => void {
  const joinedAt = now()
  const channel = client.channel(projectTopic(projectId), {
    // private: the database checks you may join. key: your entry in the
    // presence state, so two tabs of yours share one.
    config: { private: true, presence: { key: me.userId } },
  })
  channel
    // "sync" fires whenever the list is up to date again: after joining,
    // and after anyone arrives or leaves.
    .on('presence', { event: 'sync' }, () => {
      onChange(peopleFrom(channel.presenceState()))
    })
    .subscribe((status) => {
      // Joined (or joined again after a reconnect): say who you are.
      if (status === 'SUBSCRIBED') void channel.track({ ...me, joinedAt })
    })
  return () => {
    void client.removeChannel(channel)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
