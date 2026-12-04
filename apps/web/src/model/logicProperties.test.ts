import { describe, expect, it } from 'vitest'
import { createDocumentStore } from '../store/documentStore.ts'
import {
  isValueOf,
  propertiesFor,
  propertyFits,
  startingValue,
} from './logicProperties.ts'

describe('propertiesFor', () => {
  it('offers what an element of that class has', () => {
    expect(propertiesFor('Frame', false)).toContain('BackgroundColor3')
    expect(propertiesFor('Frame', false)).not.toContain('TextColor3')
    expect(propertiesFor('TextLabel', false)).toContain('TextColor3')
    expect(propertiesFor('ImageButton', false)).toContain('ImageTransparency')
    expect(propertiesFor('CanvasGroup', false)).toContain('GroupTransparency')
    // No element yet: only what every element has.
    expect(propertiesFor(null, false)).not.toContain('TextColor3')
  })

  it('leaves out what TweenService can’t animate when tweening', () => {
    const tweenable = propertiesFor('Frame', true)
    expect(tweenable).toContain('Position')
    expect(tweenable).not.toContain('Visible')
    expect(tweenable).not.toContain('ZIndex')
  })
})

describe('startingValue', () => {
  it('is the element’s current value, defaults filled in', () => {
    const store = createDocumentStore()
    const id = store
      .getState()
      .addNode(store.getState().document.rootId, 'Frame', {
        Rotation: 45,
      })
    const frame = store.getState().document.nodes[id]
    expect(startingValue('Rotation', frame)).toBe(45)
    expect(startingValue('BackgroundTransparency', frame)).toBe(0)
  })

  it('is a plain value without an element, or one that lacks it', () => {
    expect(startingValue('Size', null)).toEqual({ xs: 0, xo: 0, ys: 0, yo: 0 })
    expect(startingValue('Visible', null)).toBe(true)
    expect(propertyFits('Frame', 'TextSize')).toBe(false)
  })
})

describe('isValueOf', () => {
  it('checks a value against its property’s type', () => {
    expect(isValueOf('Rotation', 12.5)).toBe(true)
    expect(isValueOf('ZIndex', 1.5)).toBe(false)
    expect(isValueOf('Visible', 'yes')).toBe(false)
    expect(isValueOf('Position', { xs: 0, xo: 1, ys: 0, yo: 2 })).toBe(true)
    expect(isValueOf('BackgroundColor3', { r: 2, g: 0, b: 0 })).toBe(false)
  })
})
