import { describe, expect, it } from 'vitest'
import { personColor } from '../cloud/presence.ts'
import { pointersOf, presenceTarget } from './presence.ts'

describe('presenceTarget', () => {
  const link = { projectId: 'p1', userId: 'me' }

  it("is the open cloud project's channel", () => {
    expect(presenceTarget(link, 'me', false)).toBe('p1')
  })

  it('is nothing for a design that is not a cloud project', () => {
    expect(presenceTarget(null, 'me', false)).toBeNull()
  })

  it('is nothing while signed out, or signed in as someone else', () => {
    expect(presenceTarget(link, null, false)).toBeNull()
    expect(presenceTarget(link, 'other', false)).toBeNull()
  })

  it('is nothing while viewing a shared link', () => {
    expect(presenceTarget(link, 'me', true)).toBeNull()
  })
})

describe('pointersOf', () => {
  const pointer = (userId: string) => ({
    userId,
    at: null,
    side: 'design' as const,
    device: 'pc',
    selection: [],
  })
  const person = (userId: string) => ({
    userId,
    name: userId,
    avatarUrl: null,
    color: personColor(userId),
  })

  it('drops the pointer of someone who left', () => {
    const pointers = { a: pointer('a'), b: pointer('b') }
    expect(pointersOf(pointers, [person('a')])).toEqual({ a: pointer('a') })
  })
})
