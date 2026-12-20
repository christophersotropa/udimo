// The maths behind the landing page's one scroll effect, kept apart from the
// page so it can be tested without a browser.

/** Keeps a number between a lowest and a highest value. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * How far you've scrolled through a section that is taller than the window,
 * from 0 (its top is at the top of the window) to 1 (its bottom is at the
 * bottom of the window).
 *
 * `top` is the section's distance from the top of the window (negative once
 * it has scrolled past), `height` is the section's height, and
 * `windowHeight` is the window's. The distance there is to scroll is the
 * part of the section that doesn't fit: height - windowHeight.
 */
export function scrollProgress(
  top: number,
  height: number,
  windowHeight: number,
): number {
  const distance = height - windowHeight
  if (distance <= 0) return 0
  return clamp(-top / distance, 0, 1)
}

/**
 * Easing: turns steady progress into one that starts gently and ends
 * gently, so the layers don't jerk into motion ("smoothstep").
 */
export function ease(progress: number): number {
  const t = clamp(progress, 0, 1)
  return t * t * (3 - 2 * t)
}
