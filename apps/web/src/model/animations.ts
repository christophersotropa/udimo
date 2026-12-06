import { resolveProps } from './defaults.ts'
import { ease } from './easing.ts'
import {
  LOGIC_PROPERTIES,
  type LogicPropertyName,
  type LogicValue,
  propertyFits,
} from './logicProperties.ts'
import type {
  AnimationTrack,
  Keyframe,
  NodeId,
  Props,
  UiAnimation,
  UiDocument,
} from './types.ts'

// Keyframe animations: an element's properties changing over time, on
// tracks that play together, made on the timeline (the editor's) and
// played by the logic graph's "Play animation" node. The exported
// LocalScript tweens each track from keyframe to keyframe (see
// export/logic.ts). Plain TypeScript, no React.
//
// A keyframe's easing is how its track gets to it from the keyframe
// before. Before the first keyframe, the track tweens from wherever the
// property is when the animation starts.

export type AnimationId = string

// How long an animation lasts: its last keyframe's time, in seconds.
export function animationLength(animation: UiAnimation): number {
  return Math.max(
    0,
    ...animation.tracks.flatMap((track) => track.keyframes.map((k) => k.time)),
  )
}

// True if a track can play: its element is there (and isn't the
// ScreenGui), its property can be tweened and the element has it, and it
// has a keyframe.
export function trackPlays(doc: UiDocument, track: AnimationTrack): boolean {
  const element = doc.nodes[track.element]
  return (
    element !== undefined &&
    element.parentId !== null &&
    LOGIC_PROPERTIES[track.property].tween &&
    propertyFits(element.className, track.property) &&
    track.keyframes.length > 0
  )
}

// The tracks that will play, each with its keyframes in time order.
export function playableTracks(
  doc: UiDocument,
  animation: UiAnimation,
): AnimationTrack[] {
  return animation.tracks
    .filter((track) => trackPlays(doc, track))
    .map((track) => ({
      ...track,
      keyframes: [...track.keyframes].sort((a, b) => a.time - b.time),
    }))
}

// The elements an animation moves, for the script's locals.
export function animatedElements(
  doc: UiDocument,
  animation: UiAnimation,
): NodeId[] {
  return [...new Set(playableTracks(doc, animation).map((t) => t.element))]
}

// A name for a new animation: "Animation1", "Animation2"... the first
// not taken.
export function newAnimationName(doc: UiDocument): string {
  const names = new Set(
    Object.values(doc.animations ?? {}).map((animation) => animation.name),
  )
  let n = 1
  while (names.has(`Animation${n}`)) n++
  return `Animation${n}`
}

// ---------- Editing (the timeline) ----------
// Each takes an animation and gives back a changed copy, so the store can
// save it as one undo step (see updateAnimation). Keyframes are kept in
// time order.

// Times on the timeline snap to twentieths of a second.
export const SNAP_SECONDS = 0.05

// A time snapped to the grid, never below 0. (Rounded to thousandths too,
// so 0.15000000000000002 is stored as 0.15.)
export function snapTime(time: number): number {
  const snapped = Math.round(time / SNAP_SECONDS) * SNAP_SECONDS
  return Math.max(0, Math.round(snapped * 1000) / 1000)
}

// With a new track for an element's property, unless it already has one
// (an element's property only gets one track).
export function withTrack(
  animation: UiAnimation,
  track: { id: string; element: NodeId; property: LogicPropertyName },
): UiAnimation {
  const exists = animation.tracks.some(
    (t) => t.element === track.element && t.property === track.property,
  )
  if (exists) return animation
  return {
    ...animation,
    tracks: [...animation.tracks, { ...track, keyframes: [] }],
  }
}

export function withoutTrack(
  animation: UiAnimation,
  trackId: string,
): UiAnimation {
  return {
    ...animation,
    tracks: animation.tracks.filter((t) => t.id !== trackId),
  }
}

// With a keyframe added to a track, or changed (the same id). A track has
// one keyframe per moment, so one already at that time is replaced.
export function withKeyframe(
  animation: UiAnimation,
  trackId: string,
  keyframe: Keyframe,
): UiAnimation {
  return {
    ...animation,
    tracks: animation.tracks.map((track) =>
      track.id !== trackId
        ? track
        : {
            ...track,
            keyframes: [
              ...track.keyframes.filter(
                (k) =>
                  k.id !== keyframe.id &&
                  Math.abs(k.time - keyframe.time) > 1e-6,
              ),
              keyframe,
            ].sort((a, b) => a.time - b.time),
          },
    ),
  }
}

export function withoutKeyframe(
  animation: UiAnimation,
  trackId: string,
  keyframeId: string,
): UiAnimation {
  return {
    ...animation,
    tracks: animation.tracks.map((track) =>
      track.id !== trackId
        ? track
        : {
            ...track,
            keyframes: track.keyframes.filter((k) => k.id !== keyframeId),
          },
    ),
  }
}

// A keyframe, found by its track and its id.
export function findKeyframe(
  animation: UiAnimation,
  trackId: string,
  keyframeId: string,
): { track: AnimationTrack; keyframe: Keyframe } | null {
  const track = animation.tracks.find((t) => t.id === trackId)
  const keyframe = track?.keyframes.find((k) => k.id === keyframeId)
  return track && keyframe ? { track, keyframe } : null
}

// ---------- Previewing (the canvas, while the timeline is open) ----------

// `t` of the way from value `a` to value `b` (both the same kind): numbers
// directly, UDim2s, Vector2s and colours part by part. (A true/false
// can't be tweened, so it switches at the end.)
export function blend(a: LogicValue, b: LogicValue, t: number): LogicValue {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t
  if (typeof a === 'object' && typeof b === 'object') {
    const mixed: Record<string, number> = {}
    for (const [key, from] of Object.entries(a)) {
      const to = (b as Record<string, number>)[key]
      mixed[key] = from + (to - from) * t
    }
    return mixed as unknown as LogicValue
  }
  return t < 1 ? a : b
}

// A track's value `time` seconds into the animation, setting off from
// `start` (the property's value when the animation starts). Each keyframe
// is reached along its own easing from the one before; after the last
// keyframe the value stays there.
export function trackValueAt(
  track: AnimationTrack,
  time: number,
  start: LogicValue,
): LogicValue {
  const keyframes = [...track.keyframes].sort((a, b) => a.time - b.time)
  let from = { time: 0, value: start }
  for (const keyframe of keyframes) {
    if (time <= keyframe.time) {
      const span = keyframe.time - from.time
      const t = span > 0 ? (time - from.time) / span : 1
      return blend(
        from.value,
        keyframe.value,
        ease(t, keyframe.easingStyle, keyframe.easingDirection),
      )
    }
    from = keyframe
  }
  return from.value
}

// Every animated element's properties `time` seconds in, by element id,
// for drawing the canvas mid-animation. `round` counts repeats of a
// looping animation: the first sets off from the design, later rounds
// from where the last one ended (each track's last keyframe), as the
// exported script does.
export function animationPose(
  doc: UiDocument,
  animation: UiAnimation,
  time: number,
  round = 0,
): Record<NodeId, Partial<Props>> {
  const pose: Record<NodeId, Partial<Props>> = {}
  for (const track of playableTracks(doc, animation)) {
    const designed = resolveProps(doc.nodes[track.element])[
      track.property
    ] as LogicValue
    const start = round > 0 ? track.keyframes.at(-1)!.value : designed
    pose[track.element] = {
      ...pose[track.element],
      [track.property]: trackValueAt(track, time, start),
    }
  }
  return pose
}

// The document as the canvas shows it mid-animation: each posed element's
// props with its animated values on top (see animationPose). Editing tools
// measure from this, so they work on what you see.
export function posedDocument(
  doc: UiDocument,
  pose: Record<NodeId, Partial<Props>>,
): UiDocument {
  const ids = Object.keys(pose).filter((id) => doc.nodes[id])
  if (ids.length === 0) return doc
  const nodes = { ...doc.nodes }
  for (const id of ids) {
    nodes[id] = { ...nodes[id], props: { ...nodes[id].props, ...pose[id] } }
  }
  return { ...doc, nodes }
}

// The animation with element `element`'s `property` set to `value` at
// `time`, on its track: the keyframe at that time changes, or a new one
// is made there (with `newId`, easing like the keyframe before it). null
// if the animation has no track for that property of that element.
export function withValueAt(
  animation: UiAnimation,
  element: NodeId,
  property: LogicPropertyName,
  time: number,
  value: LogicValue,
  newId: string,
): UiAnimation | null {
  const track = animation.tracks.find(
    (t) => t.element === element && t.property === property,
  )
  if (!track) return null
  const at = track.keyframes.find((k) => Math.abs(k.time - time) < 1e-6)
  const before = [...track.keyframes]
    .sort((a, b) => a.time - b.time)
    .filter((k) => k.time < time)
    .at(-1)
  const keyframe: Keyframe = at
    ? { ...at, value }
    : {
        id: newId,
        time,
        value,
        easingStyle: before?.easingStyle ?? 'Quad',
        easingDirection: before?.easingDirection ?? 'Out',
      }
  return withKeyframe(animation, track.id, keyframe)
}

// ---------- Several keyframes at once (the timeline's selection) ----------

// A keyframe, picked by its track and its id.
export type KeyframePick = { track: string; key: string }

const picked = (picks: KeyframePick[], track: string, key: string) =>
  picks.some((p) => p.track === track && p.key === key)

// The animation with the picked keyframes all moved `by` seconds, keeping
// their spacing; null if that's not allowed: one would go before 0, or
// land on a keyframe that isn't moving (a track has one keyframe per
// moment).
export function withKeyframesMoved(
  animation: UiAnimation,
  picks: KeyframePick[],
  by: number,
): UiAnimation | null {
  const round = (t: number) => Math.round(t * 1000) / 1000
  let blocked = false
  const tracks = animation.tracks.map((track) => {
    const moving = track.keyframes.filter((k) => picked(picks, track.id, k.id))
    if (moving.length === 0) return track
    const staying = track.keyframes.filter(
      (k) => !picked(picks, track.id, k.id),
    )
    const moved = moving.map((k) => ({ ...k, time: round(k.time + by) }))
    if (
      moved.some(
        (k) =>
          k.time < 0 || staying.some((s) => Math.abs(s.time - k.time) < 1e-6),
      )
    ) {
      blocked = true
    }
    return {
      ...track,
      keyframes: [...staying, ...moved].sort((a, b) => a.time - b.time),
    }
  })
  return blocked ? null : { ...animation, tracks }
}

// The animation without the picked keyframes.
export function withoutKeyframes(
  animation: UiAnimation,
  picks: KeyframePick[],
): UiAnimation {
  return {
    ...animation,
    tracks: animation.tracks.map((track) => ({
      ...track,
      keyframes: track.keyframes.filter((k) => !picked(picks, track.id, k.id)),
    })),
  }
}

// The animation with the same change (an easing, say) made to every
// picked keyframe.
export function withKeyframesChanged(
  animation: UiAnimation,
  picks: KeyframePick[],
  changes: Partial<Pick<Keyframe, 'easingStyle' | 'easingDirection'>>,
): UiAnimation {
  return {
    ...animation,
    tracks: animation.tracks.map((track) => ({
      ...track,
      keyframes: track.keyframes.map((k) =>
        picked(picks, track.id, k.id) ? { ...k, ...changes } : k,
      ),
    })),
  }
}
