import { describe, expect, it } from 'vitest'
import { documentToRbxmx } from '../../export/rbxmx.ts'
import { exportWarnings } from '../../model/warnings.ts'
import { findTemplate, TEMPLATES } from './index.ts'

describe('TEMPLATES', () => {
  it('gives each template its own id, safe to put in an address', () => {
    const ids = TEMPLATES.map((template) => template.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) {
      expect(id).toMatch(/^[a-z-]+$/)
      // /edit?new=blank is the empty design.
      expect(id).not.toBe('blank')
    }
  })

  it.each(TEMPLATES)('$name builds a design that exports', (template) => {
    const doc = template.make()
    expect(Object.keys(doc.nodes).length).toBeGreaterThan(10)
    expect(documentToRbxmx(doc)).toContain('<roblox')
  })

  it.each(TEMPLATES)('$name is a fresh document each time', (template) => {
    expect(template.make()).not.toBe(template.make())
  })
})

// The templates added with the dashboard are held to a stricter rule than
// the two older examples: they fit a phone, so they open with no warnings.
describe.each(['hud', 'settings', 'daily-reward'])('the %s template', (id) => {
  it('has no export warnings', () => {
    const doc = findTemplate(id)!.make()
    const warnings = exportWarnings(doc).filter(
      (warning) => warning.level === 'warning',
    )
    expect(warnings.map((warning) => warning.message)).toEqual([])
  })
})

describe('findTemplate', () => {
  it('finds a template by id, or null', () => {
    expect(findTemplate('shop')?.name).toBe('Shop')
    expect(findTemplate('nope')).toBeNull()
  })
})
