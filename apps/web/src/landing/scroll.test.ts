import { describe, expect, it } from 'vitest'
import { clamp, ease, scrollProgress } from './scroll.ts'

describe('clamp', () => {
  it('keeps a value inside its range', () => {
    expect(clamp(5, 0, 10)).toBe(5)
    expect(clamp(-1, 0, 10)).toBe(0)
    expect(clamp(11, 0, 10)).toBe(10)
  })
})

describe('scrollProgress', () => {
  // A section 1800 px tall in a 900 px window: 900 px of scrolling.
  it('is 0 before the section reaches the top of the window', () => {
    expect(scrollProgress(200, 1800, 900)).toBe(0)
    expect(scrollProgress(0, 1800, 900)).toBe(0)
  })
  it('grows as the section scrolls past', () => {
    expect(scrollProgress(-450, 1800, 900)).toBe(0.5)
  })
  it('is 1 once the bottom of the section reaches the bottom of the window', () => {
    expect(scrollProgress(-900, 1800, 900)).toBe(1)
    expect(scrollProgress(-2000, 1800, 900)).toBe(1)
  })
  it('is 0 for a section no taller than the window', () => {
    expect(scrollProgress(-100, 900, 900)).toBe(0)
    expect(scrollProgress(-100, 400, 900)).toBe(0)
  })
})

describe('ease', () => {
  it('keeps the ends and the middle where they are', () => {
    expect(ease(0)).toBe(0)
    expect(ease(0.5)).toBe(0.5)
    expect(ease(1)).toBe(1)
  })
  it('starts and ends slowly', () => {
    expect(ease(0.1)).toBeLessThan(0.1)
    expect(ease(0.9)).toBeGreaterThan(0.9)
  })
  it('never leaves 0 to 1', () => {
    expect(ease(-3)).toBe(0)
    expect(ease(3)).toBe(1)
  })
})
