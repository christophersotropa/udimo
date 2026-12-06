import { describe, expect, it } from 'vitest'
import {
  animatedElements,
  animationLength,
  animationPose,
  blend,
  findKeyframe,
  posedDocument,
  withValueAt,
  newAnimationName,
  playableTracks,
  snapTime,
  trackValueAt,
  withKeyframe,
  withKeyframesChanged,
  withKeyframesMoved,
  withoutKeyframes,
  withoutKeyframe,
  withoutTrack,
  withTrack,
} from './animations.ts'
import { slideInDocument } from './testGraphs.ts'

describe('animations', () => {
  it('last as long as their last keyframe', () => {
    expect(animationLength(slideInDocument().animation)).toBe(0.5)
  })

  it('play their keyframes in time order', () => {
    const { doc, animation } = slideInDocument()
    const [track] = playableTracks(doc, animation)
    expect(track.keyframes.map((k) => k.time)).toEqual([0.3, 0.5])
  })

  it('skip tracks that can’t play', () => {
    const { doc, animation, shop } = slideInDocument()
    const broken = {
      ...animation,
      tracks: [
        ...animation.tracks,
        // An element that's gone, one without the property, and none at all.
        { ...animation.tracks[0], id: 'gone', element: 'deleted' },
        { ...animation.tracks[0], id: 'text', property: 'TextColor3' as const },
        { ...animation.tracks[0], id: 'empty', keyframes: [] },
        {
          ...animation.tracks[0],
          id: 'jump',
          element: shop,
          property: 'Visible' as const,
        },
      ],
    }
    expect(playableTracks(doc, broken).map((t) => t.id)).toEqual(['t1'])
    expect(animatedElements(doc, broken)).toEqual([animation.tracks[0].element])
  })

  it('get the first free name', () => {
    expect(newAnimationName(slideInDocument().doc)).toBe('Animation1')
  })
})

describe('editing an animation', () => {
  const key = (id: string, time: number) => ({
    id,
    time,
    value: 0,
    easingStyle: 'Quad' as const,
    easingDirection: 'Out' as const,
  })

  it('snaps times to twentieths of a second, never below 0', () => {
    expect(snapTime(0.32)).toBe(0.3)
    expect(snapTime(0.149)).toBe(0.15)
    expect(snapTime(-1)).toBe(0)
  })

  it('gives an element’s property one track', () => {
    const { animation, window } = slideInDocument()
    const same = withTrack(animation, {
      id: 'x',
      element: window,
      property: 'Position',
    })
    expect(same).toBe(animation)
    const more = withTrack(animation, {
      id: 'x',
      element: window,
      property: 'Rotation',
    })
    expect(more.tracks.map((t) => t.id)).toEqual(['t1', 'x'])
    expect(withoutTrack(more, 't1').tracks.map((t) => t.id)).toEqual(['x'])
  })

  it('keeps keyframes in time order, one per moment', () => {
    const { animation } = slideInDocument()
    let next = withKeyframe(animation, 't1', key('k3', 0.1))
    expect(next.tracks[0].keyframes.map((k) => k.id)).toEqual([
      'k3',
      'k1',
      'k2',
    ])
    expect(next.tracks[0].keyframes.map((k) => k.time)).toEqual([0.1, 0.3, 0.5])
    // Moving k3 onto 0.5 replaces the keyframe that was there.
    next = withKeyframe(next, 't1', key('k3', 0.5))
    expect(next.tracks[0].keyframes.map((k) => k.id)).toEqual(['k1', 'k3'])
    next = withoutKeyframe(next, 't1', 'k1')
    expect(next.tracks[0].keyframes.map((k) => k.id)).toEqual(['k3'])
    expect(findKeyframe(next, 't1', 'k3')?.keyframe.time).toBe(0.5)
    expect(findKeyframe(next, 't1', 'k1')).toBeNull()
  })
})

describe('previewing an animation', () => {
  it('blends numbers, UDim2s and colours', () => {
    expect(blend(0, 10, 0.25)).toBe(2.5)
    expect(
      blend(
        { xs: 0, xo: 0, ys: 1, yo: 100 },
        { xs: 1, xo: 10, ys: 0, yo: 0 },
        0.5,
      ),
    ).toEqual({
      xs: 0.5,
      xo: 5,
      ys: 0.5,
      yo: 50,
    })
    expect(blend({ r: 0, g: 0, b: 0 }, { r: 1, g: 0.5, b: 0 }, 0.5)).toEqual({
      r: 0.5,
      g: 0.25,
      b: 0,
    })
    expect(blend(true, false, 0.5)).toBe(true)
  })

  // A Rotation track: 90 at 1 s (Linear), then 0 at 2 s (Quad In).
  const track = {
    id: 't',
    element: 'e',
    property: 'Rotation' as const,
    keyframes: [
      {
        id: 'b',
        time: 2,
        value: 0,
        easingStyle: 'Quad' as const,
        easingDirection: 'In' as const,
      },
      {
        id: 'a',
        time: 1,
        value: 90,
        easingStyle: 'Linear' as const,
        easingDirection: 'In' as const,
      },
    ],
  }

  it('sets off from the start value to the first keyframe', () => {
    expect(trackValueAt(track, 0, 30)).toBe(30)
    expect(trackValueAt(track, 0.5, 30)).toBe(60) // halfway, Linear
    expect(trackValueAt(track, 1, 30)).toBe(90)
  })

  it('eases between keyframes, and stays at the last after it', () => {
    // Quad In, halfway through: a quarter of the way from 90 to 0.
    expect(trackValueAt(track, 1.5, 30)).toBeCloseTo(67.5)
    expect(trackValueAt(track, 5, 30)).toBe(0)
  })

  it('gives each animated element its properties at a time', () => {
    const { doc, animation, window } = slideInDocument()
    // At 0.3 s the window is at the first keyframe.
    expect(animationPose(doc, animation, 0.3)).toEqual({
      [window]: { Position: { xs: 0.5, xo: 0, ys: 0.5, yo: 0 } },
    })
    // A loop's later rounds set off from the last keyframe: at 0 s of
    // round 2 the window is still where round 1 ended.
    expect(animationPose(doc, animation, 0, 1)[window].Position).toEqual({
      xs: 0.5,
      xo: 0,
      ys: 0.45,
      yo: 0,
    })
  })
})

describe('editing at the playhead', () => {
  it('shows the document as posed, leaving the rest alone', () => {
    const { doc, window, buy } = slideInDocument()
    const posed = posedDocument(doc, { [window]: { Rotation: 45 } })
    expect(posed.nodes[window].props.Rotation).toBe(45)
    expect(posed.nodes[buy]).toBe(doc.nodes[buy])
    expect(doc.nodes[window].props.Rotation).toBeUndefined()
    expect(posedDocument(doc, {})).toBe(doc)
  })

  it('changes the keyframe at the time, or adds one there', () => {
    const { animation, window } = slideInDocument()
    const where = { xs: 0.2, xo: 0, ys: 0.2, yo: 0 }
    // At 0.3 s there's a keyframe (k1): it changes.
    const changed = withValueAt(
      animation,
      window,
      'Position',
      0.3,
      where,
      'new',
    )!
    expect(
      changed.tracks[0].keyframes.find((k) => k.id === 'k1')!.value,
    ).toEqual(where)
    expect(changed.tracks[0].keyframes).toHaveLength(2)
    // At 0.4 s there's none: one is added, easing like the one before (k1).
    const added = withValueAt(animation, window, 'Position', 0.4, where, 'new')!
    expect(added.tracks[0].keyframes.map((k) => [k.id, k.time])).toEqual([
      ['k1', 0.3],
      ['new', 0.4],
      ['k2', 0.5],
    ])
    expect(added.tracks[0].keyframes[1].easingStyle).toBe('Quad')
    // No track for that property: nothing to change.
    expect(withValueAt(animation, window, 'Rotation', 0.4, 5, 'new')).toBeNull()
  })
})

describe('several keyframes at once', () => {
  // SlideIn has k1 at 0.3 s and k2 at 0.5 s on track t1.
  const both = [
    { track: 't1', key: 'k1' },
    { track: 't1', key: 'k2' },
  ]

  it('moves them together, keeping their spacing', () => {
    const { animation } = slideInDocument()
    const moved = withKeyframesMoved(animation, both, 0.2)!
    expect(moved.tracks[0].keyframes.map((k) => k.time)).toEqual([0.5, 0.7])
  })

  it('won’t move one before 0, or onto a keyframe that stays', () => {
    const { animation } = slideInDocument()
    expect(withKeyframesMoved(animation, both, -0.4)).toBeNull()
    // k1 alone onto k2's 0.5 s.
    expect(withKeyframesMoved(animation, [both[0]], 0.2)).toBeNull()
    // Both moving: k1 may go where k2 was, since k2 moves on too.
    expect(withKeyframesMoved(animation, both, 0.2)).not.toBeNull()
  })

  it('deletes them, and changes their easing together', () => {
    const { animation } = slideInDocument()
    expect(withoutKeyframes(animation, both).tracks[0].keyframes).toEqual([])
    const eased = withKeyframesChanged(animation, both, { easingStyle: 'Sine' })
    expect(eased.tracks[0].keyframes.map((k) => k.easingStyle)).toEqual([
      'Sine',
      'Sine',
    ])
  })
})
