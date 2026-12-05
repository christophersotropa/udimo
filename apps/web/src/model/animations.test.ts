import { describe, expect, it } from 'vitest'
import {
  animatedElements,
  animationLength,
  findKeyframe,
  newAnimationName,
  playableTracks,
  snapTime,
  withKeyframe,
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
