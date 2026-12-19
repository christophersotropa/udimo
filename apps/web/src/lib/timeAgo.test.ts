import { describe, expect, it } from 'vitest'
import { timeAgo } from './timeAgo'

const NOW = new Date('2026-12-19T12:00:00Z')
const before = (minutes: number) =>
  new Date(NOW.getTime() - minutes * 60_000).toISOString()

describe('timeAgo', () => {
  it('says how long ago, in rough steps', () => {
    expect(timeAgo(before(0.5), NOW)).toBe('just now')
    expect(timeAgo(before(5), NOW)).toBe('5 min ago')
    expect(timeAgo(before(180), NOW)).toBe('3 h ago')
    expect(timeAgo(before(24 * 60), NOW)).toBe('yesterday')
    expect(timeAgo(before(4 * 24 * 60), NOW)).toBe('4 days ago')
  })

  it('gives a date after a week', () => {
    expect(timeAgo('2026-12-01T09:00:00Z', NOW)).toBe('1 Dec 2026')
  })

  it('reads the database’s times, microseconds and all', () => {
    expect(timeAgo('2026-12-19T11:49:59.123456+00:00', NOW)).toBe('10 min ago')
  })

  it('gives nothing for a time it can’t read', () => {
    expect(timeAgo('not a time', NOW)).toBe('')
  })
})
