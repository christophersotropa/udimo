import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  latestOnly,
  MAX_SELECTION,
  type PointerNote,
  readPointer,
  samePointer,
} from './pointers.ts'

const NOTE: PointerNote = {
  userId: 'u1',
  at: { x: 10, y: 20 },
  side: 'design',
  device: 'pc',
  selection: ['a', 'b'],
}

describe('readPointer', () => {
  it('accepts a well-formed note', () => {
    expect(readPointer({ ...NOTE, extra: 'ignored' })).toEqual(NOTE)
  })

  it('reads which side of the editor they are on', () => {
    expect(readPointer({ ...NOTE, side: 'logic' })?.side).toBe('logic')
    // An older tab sends no side: it can only be on Design.
    expect(readPointer({ ...NOTE, side: undefined })?.side).toBe('design')
    expect(readPointer({ ...NOTE, side: 'elsewhere' })?.side).toBe('design')
  })

  it('accepts a pointer that is off the canvas', () => {
    expect(readPointer({ ...NOTE, at: null })?.at).toBeNull()
  })

  it('refuses the wrong shape', () => {
    expect(readPointer(null)).toBeNull()
    expect(readPointer('pointer')).toBeNull()
    expect(readPointer({ ...NOTE, userId: 7 })).toBeNull()
    expect(readPointer({ ...NOTE, userId: '' })).toBeNull()
    expect(readPointer({ ...NOTE, device: 5 })).toBeNull()
    expect(readPointer({ ...NOTE, selection: 'a' })).toBeNull()
  })

  it('treats a position that is not two ordinary numbers as off the canvas', () => {
    for (const at of [
      { x: '1', y: 2 },
      { x: Infinity, y: 0 },
      { x: NaN, y: 0 },
      { x: 1e9, y: 0 },
      [1, 2],
    ]) {
      expect(readPointer({ ...NOTE, at })?.at).toBeNull()
    }
  })

  it('drops odd ids and cuts a huge selection short', () => {
    const selection = [
      5,
      null,
      'x'.repeat(500),
      ...Array.from({ length: 500 }, (_, index) => `n${index}`),
    ]
    const read = readPointer({ ...NOTE, selection })
    expect(read?.selection).toHaveLength(MAX_SELECTION)
    expect(read?.selection[0]).toBe('n0')
  })
})

describe('samePointer', () => {
  it('compares position, device and selection', () => {
    expect(samePointer(NOTE, { ...NOTE, selection: ['a', 'b'] })).toBe(true)
    expect(samePointer(NOTE, { ...NOTE, at: { x: 11, y: 20 } })).toBe(false)
    expect(samePointer(NOTE, { ...NOTE, at: null })).toBe(false)
    expect(samePointer(NOTE, { ...NOTE, device: 'phone' })).toBe(false)
    expect(samePointer(NOTE, { ...NOTE, side: 'logic' })).toBe(false)
    expect(samePointer(NOTE, { ...NOTE, selection: ['a'] })).toBe(false)
  })
})

describe('latestOnly', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('sends the first value straight away', () => {
    const send = vi.fn()
    latestOnly(send, 100).push(1)
    expect(send).toHaveBeenCalledWith(1)
  })

  it('sends only the newest value once the wait ends', () => {
    const send = vi.fn()
    const sender = latestOnly(send, 100)
    sender.push(1)
    sender.push(2)
    sender.push(3)
    expect(send).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(100)
    expect(send).toHaveBeenCalledTimes(2)
    expect(send).toHaveBeenLastCalledWith(3)
  })

  it('never sends more often than the wait', () => {
    const send = vi.fn()
    const sender = latestOnly(send, 100)
    for (let time = 0; time < 1000; time += 10) {
      sender.push(time)
      vi.advanceTimersByTime(10)
    }
    expect(send.mock.calls.length).toBeLessThanOrEqual(11)
  })

  it('goes quiet again after a pause, then sends straight away', () => {
    const send = vi.fn()
    const sender = latestOnly(send, 100)
    sender.push(1)
    vi.advanceTimersByTime(500)
    sender.push(2)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('drops what was waiting when cancelled', () => {
    const send = vi.fn()
    const sender = latestOnly(send, 100)
    sender.push(1)
    sender.push(2)
    sender.cancel()
    vi.advanceTimersByTime(500)
    expect(send).toHaveBeenCalledTimes(1)
  })
})
