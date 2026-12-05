import {
  LOGIC_PROPERTIES,
  type LogicPropertyName,
  propertyFits,
} from './logicProperties.ts'
import type {
  AnimationTrack,
  Keyframe,
  NodeId,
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
