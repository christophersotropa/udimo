// The landing page's script. The page is plain HTML (index.html) and reads
// fine without this; the script adds five small things:
//   1. the hero's layers fold together as you scroll through it,
//   2. sections ease in the first time they come into view,
//   3. the code sample's two tabs,
//   4. colour for the code samples,
//   5. the account link says "Projects" when you're signed in.
import './landing.css'
import { highlightLuau, highlightXml } from './highlight.ts'
import { ease, glide, scrollProgress } from './scroll.ts'
import { hasSavedSession } from './session.ts'

// People can ask their system for less animation; then nothing here moves.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

// 1. The hero. Its scroll position becomes a number from 0 to 1, stored on
// the element as the CSS variable --p; landing.css does the rest.
const hero = document.querySelector<HTMLElement>('[data-explode]')
// A mouse wheel scrolls in steps, so the drawn value glides toward the
// scroll position over a few frames instead of jumping with each step.
const SMOOTHING_MS = 90
let shown = 0 // the --p currently drawn
let lastFrame = 0 // when the last frame ran, in ms
let frameAsked = false
function heroTarget(): number {
  if (!hero || reducedMotion.matches) return 0
  const box = hero.getBoundingClientRect()
  return ease(scrollProgress(box.top, box.height, window.innerHeight))
}
function updateHero(now: number) {
  frameAsked = false
  if (!hero) return
  const target = heroTarget()
  // Cap the gap so a frame after the tab was hidden doesn't count as a
  // long glide; reduced motion jumps straight there.
  const elapsed = Math.min(now - lastFrame, 50)
  lastFrame = now
  shown = reducedMotion.matches
    ? target
    : glide(shown, target, elapsed, SMOOTHING_MS)
  hero.style.setProperty('--p', shown.toFixed(4))
  if (shown !== target) askForFrame() // not caught up yet: draw again
}
// Scrolling can fire many times between two screen redraws, so the work is
// done once per redraw (requestAnimationFrame), not once per event.
function askForFrame() {
  if (frameAsked) return
  frameAsked = true
  requestAnimationFrame(updateHero)
}
window.addEventListener('scroll', askForFrame, { passive: true })
window.addEventListener('resize', askForFrame)
reducedMotion.addEventListener('change', askForFrame)
// On load, start already at the right place (no glide from the top).
shown = heroTarget()
hero?.style.setProperty('--p', shown.toFixed(4))

// 2. Reveals. An IntersectionObserver tells us when an element scrolls into
// view. The "js" class is what hides the not-yet-seen ones (landing.css),
// so without this script everything simply shows.
document.documentElement.classList.add('js')
const seen = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      entry.target.classList.add('in')
      seen.unobserve(entry.target)
    }
  },
  { rootMargin: '0px 0px -6% 0px' },
)
for (const element of document.querySelectorAll('[data-reveal]'))
  seen.observe(element)

// Looping animations (the cursors) only run while they're on screen.
const looping = new IntersectionObserver((entries) => {
  for (const entry of entries)
    entry.target.classList.toggle('playing', entry.isIntersecting)
})
for (const element of document.querySelectorAll('[data-loop]'))
  looping.observe(element)

// 3. Tabs. Clicking a tab shows its panel and hides the others; the left
// and right arrow keys move between tabs, as tabs do elsewhere.
for (const list of document.querySelectorAll('[role="tablist"]')) {
  const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')]
  function select(tab: HTMLElement) {
    for (const other of tabs) {
      const chosen = other === tab
      other.setAttribute('aria-selected', String(chosen))
      other.tabIndex = chosen ? 0 : -1
      const panel = document.getElementById(
        other.getAttribute('aria-controls') ?? '',
      )
      if (panel) panel.hidden = !chosen
    }
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(tab))
    tab.addEventListener('keydown', (event) => {
      const step =
        event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
      if (step === 0) return
      event.preventDefault()
      const next = tabs[(index + step + tabs.length) % tabs.length]
      select(next)
      next.focus()
    })
  })
}

// 4. Code colours.
for (const code of document.querySelectorAll<HTMLElement>(
  'code[data-language]',
)) {
  const text = code.textContent ?? ''
  code.innerHTML =
    code.dataset.language === 'xml' ? highlightXml(text) : highlightLuau(text)
}

// 5. The account link. Signed out it reads "Sign in" and goes to the
// dashboard's sign-in buttons; signed in, it's the way to your projects.
function savedSession(): boolean {
  try {
    return hasSavedSession(window.localStorage)
  } catch {
    return false // the browser blocks storage
  }
}
if (savedSession()) {
  for (const link of document.querySelectorAll<HTMLAnchorElement>(
    '[data-account-link]',
  )) {
    link.textContent = 'Projects'
    link.href = '/projects'
  }
}
