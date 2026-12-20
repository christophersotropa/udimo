import { describe, expect, it } from 'vitest'
import { escapeHtml, highlightLuau, highlightXml } from './highlight.ts'

describe('escapeHtml', () => {
  it('escapes the characters HTML treats specially', () => {
    expect(escapeHtml('<a> & <b>')).toBe('&lt;a&gt; &amp; &lt;b&gt;')
  })
})

describe('highlightXml', () => {
  it('colours a tag, its attribute values and the number inside', () => {
    expect(highlightXml('<float name="TextSize">32</float>')).toBe(
      '<span class="tag-name">&lt;float name=<span class="string">"TextSize"</span>&gt;</span>' +
        '<span class="number">32</span>' +
        '<span class="tag-name">&lt;/float&gt;</span>',
    )
  })
  it('colours negative numbers whole', () => {
    expect(highlightXml('<XO>-24</XO>')).toContain(
      '<span class="number">-24</span>',
    )
  })
  it('leaves plain text between tags alone', () => {
    expect(highlightXml('<string name="Name">BuyButton</string>')).toContain(
      '</span>BuyButton<span',
    )
  })
  it('colours a comment as one piece, numbers and all', () => {
    expect(highlightXml('<!-- 22 more properties -->')).toBe(
      '<span class="comment">&lt;!-- 22 more properties --&gt;</span>',
    )
  })
})

describe('highlightLuau', () => {
  it('colours strings and numbers', () => {
    expect(
      highlightLuau('Size = UDim2.new(0, 200, 0, -64), Text = "Buy"'),
    ).toBe(
      'Size = UDim2.new(<span class="number">0</span>, <span class="number">200</span>, ' +
        '<span class="number">0</span>, <span class="number">-64</span>), ' +
        'Text = <span class="string">"Buy"</span>',
    )
  })
  it('does not colour the digit in a name like UDim2', () => {
    expect(highlightLuau('UDim2.new()')).toBe('UDim2.new()')
  })
  it('colours a comment to the end of its line', () => {
    expect(highlightLuau('-- 22 more\nx')).toBe(
      '<span class="comment">-- 22 more</span>\nx',
    )
  })
  it('escapes what it does not colour', () => {
    expect(highlightLuau('a < b')).toBe('a &lt; b')
  })
})
