import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { aiDesignSchema } from './design.ts'
import { testShop } from './testDesign.ts'

type Json = Record<string, unknown>

/** Every object inside the schema, however deep. */
function everyObject(value: unknown): Json[] {
  if (Array.isArray(value)) return value.flatMap(everyObject)
  if (typeof value !== 'object' || value === null) return []
  return [value as Json, ...Object.values(value).flatMap(everyObject)]
}

// Claude refuses a schema that uses a JSON Schema feature it doesn't
// support, so a change to design.ts that would break every request fails
// here first. The rules:
// https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules
describe('the JSON Schema for the AI', () => {
  const objects = everyObject(z.toJSONSchema(aiDesignSchema))

  it.each([
    'oneOf',
    'not',
    'minimum',
    'maximum',
    'exclusiveMinimum',
    'exclusiveMaximum',
    'multipleOf',
    'minItems',
    'maxItems',
    '$defs',
  ])('doesn’t use %s', (keyword) => {
    expect(objects.filter((each) => keyword in each)).toEqual([])
  })

  it('requires every field, and allows no others', () => {
    const shapes = objects.filter((each) => each.type === 'object')
    expect(shapes.length).toBeGreaterThan(5)
    for (const shape of shapes) {
      expect(shape.additionalProperties).toBe(false)
      expect(shape.required).toEqual(Object.keys(shape.properties as Json))
    }
  })
})

describe('aiDesignSchema', () => {
  it('accepts a complete design', () => {
    expect(aiDesignSchema.safeParse(testShop()).success).toBe(true)
  })
})
