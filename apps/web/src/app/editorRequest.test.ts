import { describe, expect, it } from 'vitest'
import {
  editorUrl,
  readEditorRequest,
  withoutEditorRequest,
} from './editorRequest.ts'

describe('editorUrl', () => {
  it('makes the address for each request', () => {
    expect(editorUrl({ kind: 'device' })).toBe('/edit')
    expect(editorUrl({ kind: 'blank' })).toBe('/edit?new=blank')
    expect(editorUrl({ kind: 'template', id: 'shop' })).toBe('/edit?new=shop')
    expect(editorUrl({ kind: 'project', id: 'a1b2' })).toBe(
      '/edit?project=a1b2',
    )
  })
  it('escapes an id with odd characters', () => {
    expect(editorUrl({ kind: 'project', id: 'a&b' })).toBe(
      '/edit?project=a%26b',
    )
  })
})

describe('readEditorRequest', () => {
  it('reads back what editorUrl wrote', () => {
    for (const request of [
      { kind: 'blank' } as const,
      { kind: 'template', id: 'daily-reward' } as const,
      { kind: 'project', id: 'a&b' } as const,
    ]) {
      const search = editorUrl(request).slice('/edit'.length)
      expect(readEditorRequest(search)).toEqual(request)
    }
  })
  it('is null for a plain visit, or something it does not know', () => {
    expect(readEditorRequest('')).toBeNull()
    expect(readEditorRequest('?new=')).toBeNull()
    expect(readEditorRequest('?project=')).toBeNull()
    expect(readEditorRequest('?share=abc')).toBeNull()
  })
})

describe('withoutEditorRequest', () => {
  it('removes the request and keeps the rest', () => {
    expect(
      withoutEditorRequest('https://udimo.test/edit?project=1&signin=github'),
    ).toBe('https://udimo.test/edit?signin=github')
    expect(withoutEditorRequest('https://udimo.test/edit?new=blank')).toBe(
      'https://udimo.test/edit',
    )
  })
})
