import { describe, expect, it } from 'vitest'
import { ease } from './easing.ts'
import { EASING_DIRECTION, EASING_STYLE, enumNames } from './enums.ts'

const styles = enumNames(EASING_STYLE)
const directions = enumNames(EASING_DIRECTION)

describe('ease', () => {
  it('starts at 0 and ends at 1, every style and direction', () => {
    for (const style of styles) {
      for (const direction of directions) {
        expect(ease(0, style, direction)).toBeCloseTo(0, 6)
        expect(ease(1, style, direction)).toBeCloseTo(1, 6)
      }
    }
  })

  it('moves evenly when Linear', () => {
    expect(ease(0.3, 'Linear', 'In')).toBeCloseTo(0.3)
    expect(ease(0.3, 'Linear', 'InOut')).toBeCloseTo(0.3)
  })

  it('is slow at the start In, slow at the end Out, both InOut', () => {
    expect(ease(0.5, 'Quad', 'In')).toBeCloseTo(0.25)
    expect(ease(0.5, 'Quad', 'Out')).toBeCloseTo(0.75)
    expect(ease(0.25, 'Quad', 'InOut')).toBeCloseTo(0.125)
    expect(ease(0.5, 'Quad', 'InOut')).toBeCloseTo(0.5)
    expect(ease(0.5, 'Cubic', 'In')).toBeCloseTo(0.125)
  })

  it('pulls back with Back, overshoots with Elastic, lands with Bounce', () => {
    // Back In goes below 0 before setting off; Back Out overshoots 1.
    expect(ease(0.2, 'Back', 'In')).toBeLessThan(0)
    expect(ease(0.8, 'Back', 'Out')).toBeGreaterThan(1)
    // Elastic Out swings past 1 early on.
    expect(
      Math.max(...[0.1, 0.15, 0.2].map((t) => ease(t, 'Elastic', 'Out'))),
    ).toBeGreaterThan(1)
    // Bounce Out touches 1 at the first bounce (t = 1 / 2.75) and never
    // goes past it.
    expect(ease(1 / 2.75, 'Bounce', 'Out')).toBeCloseTo(1)
    for (let t = 0; t <= 1; t += 0.05) {
      expect(ease(t, 'Bounce', 'Out')).toBeLessThanOrEqual(1 + 1e-9)
    }
  })

  it('keeps the time between 0 and 1', () => {
    expect(ease(-1, 'Quad', 'Out')).toBe(0)
    expect(ease(2, 'Quad', 'Out')).toBe(1)
  })
})
