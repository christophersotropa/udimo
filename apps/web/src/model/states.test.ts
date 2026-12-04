import { describe, expect, it } from 'vitest'
import {
  createDocumentStore,
  type ElementClassName,
} from '../store/documentStore.ts'
import { looksOf, stateSeconds } from './states.ts'
import type { ElementStates, Props } from './types.ts'

// One element of `className` with `props` and `states`.
function element(
  className: ElementClassName,
  states: ElementStates,
  props: Props = {},
) {
  const store = createDocumentStore()
  const id = store
    .getState()
    .addNode(store.getState().document.rootId, className, props)
  store.getState().setStates(id, states)
  return store.getState().document.nodes[id]
}

const red = { r: 1, g: 0, b: 0 }
const blue = { r: 0, g: 0, b: 1 }

describe('looksOf', () => {
  it('is null with no looks, or looks that change nothing', () => {
    expect(looksOf(element('Frame', {}))).toBeNull()
    expect(looksOf(element('Frame', { hover: {} }))).toBeNull()
  })

  it('gives every look every property any look changes', () => {
    const button = element(
      'TextButton',
      {
        hover: { BackgroundColor3: red },
        pressed: { Size: { xs: 0, xo: 190, ys: 0, yo: 45 } },
      },
      { BackgroundColor3: blue },
    )
    const designedSize = { xs: 0, xo: 200, ys: 0, yo: 50 } // TextButton's default
    expect(looksOf(button)).toEqual({
      normal: { BackgroundColor3: blue, Size: designedSize },
      hover: { BackgroundColor3: red, Size: designedSize },
      // Pressed builds on hover: held down, the mouse is still over it.
      pressed: {
        BackgroundColor3: red,
        Size: { xs: 0, xo: 190, ys: 0, yo: 45 },
      },
    })
  })

  it('keeps pressed for buttons only, and only properties the class has', () => {
    const frame = element('Frame', {
      hover: { BackgroundTransparency: 0.5, TextColor3: red },
      pressed: { BackgroundTransparency: 1 },
    })
    expect(looksOf(frame)).toEqual({
      normal: { BackgroundTransparency: 0 },
      hover: { BackgroundTransparency: 0.5 },
    })
  })
})

describe('stateSeconds', () => {
  it('defaults to a quick change', () => {
    expect(stateSeconds(element('Frame', {}))).toBe(0.15)
    expect(stateSeconds(element('Frame', { seconds: 0.4 }))).toBe(0.4)
  })
})
