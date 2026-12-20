import { describe, expect, it } from 'vitest'
import { createAssembler, readSaved, toParts } from './edits.ts'

describe('toParts', () => {
  it('sends a short text as one part', () => {
    expect(toParts('hello', 'b1', 10)).toEqual([
      { batch: 'b1', index: 0, count: 1, text: 'hello' },
    ])
  })

  it('cuts a long text into parts that fit', () => {
    const parts = toParts('abcdefghij', 'b1', 4)
    expect(parts.map((part) => part.text)).toEqual(['abcd', 'efgh', 'ij'])
    expect(parts.every((part) => part.count === 3)).toBe(true)
  })
})

describe('createAssembler', () => {
  it('puts the parts back together', () => {
    const assembler = createAssembler()
    const [first, second, third] = toParts('abcdefghij', 'b1', 4)
    expect(assembler.add(first)).toBeNull()
    expect(assembler.add(second)).toBeNull()
    expect(assembler.add(third)).toBe('abcdefghij')
  })

  it('keeps two texts under way apart', () => {
    const assembler = createAssembler()
    const one = toParts('aaaabb', 'one', 4)
    const two = toParts('ccccdd', 'two', 4)
    assembler.add(one[0])
    assembler.add(two[0])
    expect(assembler.add(one[1])).toBe('aaaabb')
    expect(assembler.add(two[1])).toBe('ccccdd')
  })

  it('gives up on a text when a part went missing', () => {
    const assembler = createAssembler()
    const [first, , third] = toParts('abcdefghij', 'b1', 4)
    assembler.add(first)
    expect(assembler.add(third)).toBeNull()
  })

  it('ignores anything that is not a part', () => {
    const assembler = createAssembler()
    expect(assembler.add(null)).toBeNull()
    expect(
      assembler.add({ batch: 'b1', index: 0, count: 0, text: '' }),
    ).toBeNull()
    expect(
      assembler.add({ batch: 'b1', index: 2, count: 1, text: '' }),
    ).toBeNull()
    expect(assembler.add({ batch: 7, index: 0, count: 1, text: '' })).toBeNull()
  })
})

describe('readSaved', () => {
  it('reads the time of a save', () => {
    const updatedAt = '2026-12-20T10:00:00.000Z'
    expect(readSaved({ updatedAt })).toEqual({ updatedAt })
  })

  it('refuses anything else', () => {
    expect(readSaved(null)).toBeNull()
    expect(readSaved({ updatedAt: 5 })).toBeNull()
    expect(readSaved({ updatedAt: 'yesterday-ish' })).toBeNull()
  })
})
