import { describe, expect, it } from 'vitest'
import {
  animatedElements,
  animationLength,
  newAnimationName,
  playableTracks,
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
