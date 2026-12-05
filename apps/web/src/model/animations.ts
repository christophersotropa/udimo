import { LOGIC_PROPERTIES, propertyFits } from './logicProperties.ts'
import type {
  AnimationTrack,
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
