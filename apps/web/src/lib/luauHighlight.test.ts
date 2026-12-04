import { describe, expect, it } from 'vitest'
import { highlightLuau } from './luauHighlight.ts'

describe('highlightLuau', () => {
  it('colours keywords, names and strings', () => {
    expect(
      highlightLuau('local shopWindow = gui:WaitForChild("Shop")'),
    ).toEqual([
      { kind: 'keyword', text: 'local' },
      { kind: 'plain', text: ' shopWindow = gui:WaitForChild(' },
      { kind: 'string', text: '"Shop"' },
      { kind: 'plain', text: ')' },
    ])
  })

  it('colours a comment to the end of the line', () => {
    expect(highlightLuau('x = 1 -- "not a string"')).toEqual([
      { kind: 'plain', text: 'x = ' },
      { kind: 'number', text: '1' },
      { kind: 'plain', text: ' ' },
      { kind: 'comment', text: '-- "not a string"' },
    ])
  })

  it('keeps escaped quotes inside a string', () => {
    expect(highlightLuau('f("say \\"hi\\"")')).toEqual([
      { kind: 'plain', text: 'f(' },
      { kind: 'string', text: '"say \\"hi\\""' },
      { kind: 'plain', text: ')' },
    ])
  })

  it('treats digits in a name as part of the name, and true as a keyword', () => {
    expect(highlightLuau('\tshop2.Visible = not true')).toEqual([
      { kind: 'plain', text: '\tshop2.Visible = ' },
      { kind: 'keyword', text: 'not' },
      { kind: 'plain', text: ' ' },
      { kind: 'keyword', text: 'true' },
    ])
  })

  it('colours a string left open to the end of the line', () => {
    expect(highlightLuau('"open')).toEqual([{ kind: 'string', text: '"open' }])
  })
})
