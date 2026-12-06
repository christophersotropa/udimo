import type { EasingDirection, EasingStyle } from './enums.ts'

// Roblox's easing curves, for previewing tweens and animations in the
// editor. Plain TypeScript, no React.
//
// An easing curve turns "how far through the time" (0 at the start, 1 at
// the end) into "how far along the value is". Linear moves evenly; Quad
// speeds up (In), slows down (Out), or both (InOut); Back pulls back a
// little first; Elastic wobbles; Bounce bounces. These are the standard
// formulas (Robert Penner's easing equations) that TweenService follows.

// Each style's "In" curve: slow at the start.
const IN: Record<EasingStyle, (t: number) => number> = {
  Linear: (t) => t,
  Sine: (t) => 1 - Math.cos((t * Math.PI) / 2),
  Quad: (t) => t ** 2,
  Cubic: (t) => t ** 3,
  Quart: (t) => t ** 4,
  Quint: (t) => t ** 5,
  Exponential: (t) => (t === 0 ? 0 : 2 ** (10 * t - 10)),
  Circular: (t) => 1 - Math.sqrt(1 - t ** 2),
  // Pulls back (below 0) before setting off.
  Back: (t) => {
    const c1 = 1.70158
    return (c1 + 1) * t ** 3 - c1 * t ** 2
  },
  // Wobbles with growing swings, then snaps to the end.
  Elastic: (t) =>
    t === 0 || t === 1
      ? t
      : -(2 ** (10 * t - 10)) *
        Math.sin((t * 10 - 10.75) * ((2 * Math.PI) / 3)),
  // Bounce In is Bounce Out played backwards.
  Bounce: (t) => 1 - bounceOut(1 - t),
}

// The ball dropping and bouncing to rest at 1.
function bounceOut(t: number): number {
  const n = 7.5625
  const d = 2.75
  if (t < 1 / d) return n * t * t
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375
  return n * (t -= 2.625 / d) * t + 0.984375
}

// How far along the value is at `t` (0 to 1, kept in that range) of the
// way through, for a style and direction. Out is In turned round (fast at
// the start, gentle at the end); InOut is In for the first half and Out
// for the second.
export function ease(
  t: number,
  style: EasingStyle,
  direction: EasingDirection,
): number {
  const x = Math.min(1, Math.max(0, t))
  const curve = IN[style]
  if (direction === 'In') return curve(x)
  if (direction === 'Out') return 1 - curve(1 - x)
  return x < 0.5 ? curve(2 * x) / 2 : 1 - curve(2 - 2 * x) / 2
}
