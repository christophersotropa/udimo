import type { Color3 } from '../model/types.ts'
import type { Value } from './instances.ts'
import { luauString } from './luauString.ts'

// Property values written as Luau expressions: UDim2.new(...),
// Color3.fromRGB(...), Enum.FillDirection.Vertical... Shared by the
// builder script (luau.ts) and the logic graph's LocalScript (logic.ts).

// Numbers as Luau understands them. JavaScript's own formatting (like 0.5,
// -24, 1e-7) is valid Luau too.
// A number in Luau. Infinity (UISizeConstraint's MaxSize with no limit) is
// math.huge, Luau's name for it.
export const num = (n: number) =>
  n === Infinity ? 'math.huge' : n === -Infinity ? '-math.huge' : String(n)

// A color. Colors picked in Udimo are whole steps of 1/255, so they're
// written the way Roblox developers usually write them, Color3.fromRGB(20,
// 20, 30). Anything else (from a gradient, say) uses Color3.new with 0..1.
function luauColor(c: Color3): string {
  const channels = [c.r, c.g, c.b].map((channel) => channel * 255)
  if (channels.every((v) => Math.abs(v - Math.round(v)) < 1e-6)) {
    return `Color3.fromRGB(${channels.map((v) => Math.round(v)).join(', ')})`
  }
  return `Color3.new(${num(c.r)}, ${num(c.g)}, ${num(c.b)})`
}

// One property value as a Luau expression.
export function luauValue(value: Value): string {
  switch (value.type) {
    case 'string':
    case 'Content':
    case 'source':
      return luauString(value.value)
    case 'bool':
      return String(value.value)
    case 'int':
    case 'float':
      return num(value.value)
    case 'enum':
      // In a script, enums are written by name: Enum.FillDirection.Vertical.
      return `Enum.${value.enumName}.${value.item}`
    case 'UDim':
      return `UDim.new(${num(value.value.s)}, ${num(value.value.o)})`
    case 'UDim2': {
      const v = value.value
      return `UDim2.new(${num(v.xs)}, ${num(v.xo)}, ${num(v.ys)}, ${num(v.yo)})`
    }
    case 'Vector2':
      return `Vector2.new(${num(value.value.x)}, ${num(value.value.y)})`
    case 'Rect': {
      const r = value.value
      return `Rect.new(${num(r.minX)}, ${num(r.minY)}, ${num(r.maxX)}, ${num(r.maxY)})`
    }
    case 'Color3':
      return luauColor(value.value)
    case 'Font':
      return `Font.new(${luauString(value.family)}, Enum.FontWeight.${value.weight}, Enum.FontStyle.${value.style})`
    case 'ColorSequence':
      return `ColorSequence.new({ ${value.value
        .map(
          ({ time, color }) =>
            `ColorSequenceKeypoint.new(${num(time)}, ${luauColor(color)})`,
        )
        .join(', ')} })`
    case 'NumberSequence':
      return `NumberSequence.new({ ${value.value
        .map(
          ({ time, value: v }) =>
            `NumberSequenceKeypoint.new(${num(time)}, ${num(v)})`,
        )
        .join(', ')} })`
  }
}
