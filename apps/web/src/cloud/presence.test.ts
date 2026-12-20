import { describe, expect, it, vi } from 'vitest'
import {
  joinPresence,
  peopleFrom,
  PERSON_COLORS,
  personColor,
  type PresenceClient,
  projectTopic,
} from './presence.ts'

describe('projectTopic', () => {
  it("names a project's channel", () => {
    expect(projectTopic('abc')).toBe('project:abc')
  })
})

describe('personColor', () => {
  it('gives the same person the same colour every time', () => {
    expect(personColor('user-1')).toBe(personColor('user-1'))
    expect(PERSON_COLORS).toContain(personColor('user-1'))
  })

  it('spreads different people over the colours', () => {
    const used = new Set(
      Array.from({ length: 40 }, (_, index) => personColor(`user-${index}`)),
    )
    expect(used.size).toBeGreaterThan(4)
  })
})

describe('peopleFrom', () => {
  const note = (userId: string, joinedAt: number, name = userId) => ({
    userId,
    name,
    avatarUrl: null,
    joinedAt,
  })

  it('lists people in the order they arrived', () => {
    const people = peopleFrom({
      b: [note('b', 20, 'Bea')],
      a: [note('a', 10, 'Ann')],
    })
    expect(people.map((person) => person.name)).toEqual(['Ann', 'Bea'])
    expect(people[0].color).toBe(personColor('a'))
  })

  it('lists someone with two tabs open once', () => {
    const people = peopleFrom({
      a: [note('a', 30), note('a', 10)],
      other: [note('a', 20)],
    })
    expect(people).toHaveLength(1)
  })

  it("doesn't trust what other browsers send", () => {
    const people = peopleFrom({
      junk: 'not a list',
      empty: [null, 5, {}, { userId: '' }, { userId: 7 }],
      odd: [
        {
          userId: 'x',
          name: 42,
          avatarUrl: 'javascript:alert(1)',
          joinedAt: 'soon',
        },
      ],
      long: [{ userId: 'y', name: 'n'.repeat(500), joinedAt: 1 }],
    })
    expect(people).toEqual([
      {
        userId: 'x',
        name: 'Someone',
        avatarUrl: null,
        color: personColor('x'),
      },
      {
        userId: 'y',
        name: 'n'.repeat(60),
        avatarUrl: null,
        color: personColor('y'),
      },
    ])
  })

  it('gives nobody for a state that is not an object', () => {
    expect(peopleFrom(null)).toEqual([])
    expect(peopleFrom('x')).toEqual([])
  })
})

// A pretend Realtime channel: remembers what it was asked, and lets the
// test play the server's part (subscribed, the list changed).
function fakeClient() {
  let state: unknown = {}
  let onSync = () => {}
  let onStatus = (_status: string) => {}
  const channel = {
    on: vi.fn((_type: string, _filter: unknown, callback: () => void) => {
      onSync = callback
      return channel
    }),
    subscribe: vi.fn((callback: (status: string) => void) => {
      onStatus = callback
      return channel
    }),
    track: vi.fn(async (_note: unknown) => 'ok'),
    presenceState: () => state,
  }
  const client = {
    channel: vi.fn((_topic: string, _options: unknown) => channel),
    removeChannel: vi.fn(async (_channel: unknown) => 'ok'),
  }
  return {
    client: client as unknown as PresenceClient,
    spies: client,
    channel,
    serverSays: (status: string) => onStatus(status),
    serverSends: (next: unknown) => {
      state = next
      onSync()
    },
  }
}

describe('joinPresence', () => {
  const me = { userId: 'me', name: 'Me', avatarUrl: null }

  it('joins the private channel of that project', () => {
    const { client, spies } = fakeClient()
    joinPresence(client, 'p1', me, () => {})
    expect(spies.channel).toHaveBeenCalledWith('project:p1', {
      config: { private: true, presence: { key: 'me' } },
    })
  })

  it('announces you once joined, and again after a reconnect', () => {
    const { client, channel, serverSays } = fakeClient()
    joinPresence(
      client,
      'p1',
      me,
      () => {},
      () => 123,
    )
    expect(channel.track).not.toHaveBeenCalled()
    serverSays('SUBSCRIBED')
    expect(channel.track).toHaveBeenCalledWith({ ...me, joinedAt: 123 })
    serverSays('CHANNEL_ERROR') // refused or dropped: nothing announced
    serverSays('SUBSCRIBED')
    expect(channel.track).toHaveBeenCalledTimes(2)
  })

  it('reports the people each time the list changes', () => {
    const { client, serverSends } = fakeClient()
    const onChange = vi.fn()
    joinPresence(client, 'p1', me, onChange)
    serverSends({ me: [{ ...me, joinedAt: 1 }] })
    expect(onChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ userId: 'me', name: 'Me' }),
    ])
  })

  it('leaves the channel when asked', () => {
    const { client, spies, channel } = fakeClient()
    const leave = joinPresence(client, 'p1', me, () => {})
    leave()
    expect(spies.removeChannel).toHaveBeenCalledWith(channel)
  })
})
