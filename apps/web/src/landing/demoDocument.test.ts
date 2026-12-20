import { describe, expect, it } from 'vitest'
import { countInstances, exportTree } from '../export/instances.ts'
import { documentToLuau } from '../export/luau.ts'
import { documentToRbxmx } from '../export/rbxmx.ts'
// "?raw" makes Vite load the page as a string (as the export tests do).
import page from '../../index.html?raw'
import { createShopDemo, DEMO_ITEMS } from '../app/templates/shop.ts'

// The landing page (index.html) draws the demo shop by hand and prints
// facts about it. These tests hold the page to the real document: if either
// changes without the other, a test fails.
const doc = createShopDemo()

/** The text inside the page's code sample for one language, unescaped. */
function sample(language: string): string[] {
  const match = page.match(
    new RegExp(`<code data-language="${language}">([\\s\\S]*?)</code>`),
  )
  if (!match) throw new Error(`no ${language} sample on the page`)
  return match[1]
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

describe('the landing page demo', () => {
  const instances = countInstances(exportTree(doc))

  it('prints the real instance count', () => {
    expect(instances).toBe(58)
    // Twice: on the ScreenGui's label and under the finished design.
    expect(page.split(`${instances} instances`).length - 1).toBe(2)
  })

  it('shows every item for sale', () => {
    for (const item of DEMO_ITEMS) {
      expect(page).toContain(`>${item.name}<`)
      expect(page).toContain(`>${item.rarity}<`)
      expect(page).toContain(`>${item.price}<`)
    }
  })

  it('shows .rbxmx lines taken from the real export', () => {
    const exported = documentToRbxmx(doc)
    const lines = sample('xml')
    expect(lines.length).toBeGreaterThan(5)
    for (const line of lines) {
      if (line.startsWith('<!--')) continue // the "more properties" note
      expect(exported).toContain(line)
    }
  })

  it('shows Luau lines taken from the real export', () => {
    const exported = documentToLuau(doc)
    const lines = sample('luau')
    expect(lines.length).toBeGreaterThan(5)
    for (const line of lines) {
      if (line.startsWith('--')) continue
      expect(exported).toContain(line)
    }
  })

  it('counts the properties it leaves out correctly', () => {
    // The first BuyButton's properties in the export, less the six shown.
    const exported = documentToRbxmx(doc)
    const start = exported.indexOf('<string name="Name">BuyButton</string>')
    const end = exported.indexOf('</Properties>', start)
    const total = exported.slice(start, end).trim().split('\n').length
    expect(page).toContain(`&lt;!-- ${total - 6} more properties --&gt;`)
    expect(page).toContain(`-- ${total - 6} more properties`)
  })
})
