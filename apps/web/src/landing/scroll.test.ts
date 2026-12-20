import { describe, expect, it } from 'vitest'
import { clamp, ease, glide, scrollProgress } from './scroll.ts'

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

describe('glide', () => {
  it('moves part of the way toward the target', () => {
    const next = glide(0, 1, 16, 90)
    expect(next).toBeGreaterThan(0)
    expect(next).toBeLessThan(1)
  })
  it('covers more ground when more time has passed', () => {
    expect(glide(0, 1, 32, 90)).toBeGreaterThan(glide(0, 1, 16, 90))
  })
  it('snaps to the target once it is close', () => {
    expect(glide(0.9999, 1, 16, 90)).toBe(1)
  })
  it('works going backwards too', () => {
    const next = glide(1, 0, 16, 90)
    expect(next).toBeLessThan(1)
    expect(next).toBeGreaterThan(0)
  })
})
