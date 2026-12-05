import type { UiDocument } from '../model/types.ts'
import { luauString } from './luauString.ts'
import { luauValue } from './luauValue.ts'
import { compileLogic } from './logic.ts'
import { type ExportInstance, exportTree, type Property } from './instances.ts'

// Writes a document as a Luau script for Roblox Studio's Command Bar. Pasted
// in and run, it builds the ScreenGui in StarterGui with Instance.new and
// selects it. Which properties each instance gets is decided in
// instances.ts, the same list the .rbxmx file uses; this file only knows
// how to write them as Luau.

// The table of properties passed to make(), one per line.
function propertyTable(properties: Property[]): string[] {
  return properties
    .filter((property) => property.only !== 'rbxmx')
    .map((property) => `\t${property.name} = ${luauValue(property.value)},`)
}

export function documentToLuau(
  doc: UiDocument,
  options: { resetOnSpawn?: boolean; buttonScript?: boolean } = {},
): string {
  const tree = exportTree(doc, options)
  const name = doc.nodes[doc.rootId].name
  const lines = [
    '-- Made with Udimo.',
    "-- Paste this into Roblox Studio's Command Bar (View > Command Bar) and press Enter.",
    `-- It adds the ScreenGui ${luauString(name)} to StarterGui and selects it.`,
    '',
    '-- Makes one instance: sets its properties, then its parent last, so',
    '-- Roblox only draws it once it is fully set up.',
    'local function make(className, parent, properties)',
    '\tlocal instance = Instance.new(className)',
    '\tfor property, value in pairs(properties) do',
    '\t\tinstance[property] = value',
    '\tend',
    '\tinstance.Parent = parent',
    '\treturn instance',
    'end',
    '',
    // A table instead of one local variable per instance: Luau allows at
    // most 200 local variables in a script, and big UIs have more parts.
    '-- The instances other instances go inside, by number.',
    'local made = {}',
    '',
  ]

  let count = 0
  // Writes one make() call, then the calls for its children. Only
  // instances that have children are kept in `made`, to parent them.
  function write(instance: ExportInstance, parent: string) {
    const call = `make(${luauString(instance.className)}, ${parent}, {`
    let ref: string | null = null
    if (instance.children.length > 0 || parent.startsWith('game:')) {
      ref = `made[${++count}]`
      lines.push(`${ref} = ${call}`)
    } else {
      lines.push(call)
    }
    lines.push(...propertyTable(instance.properties), '})')
    for (const child of instance.children) write(child, ref!)
  }

  // The RemoteEvents the UI's script talks to the server through. They
  // live in ReplicatedStorage, outside the ScreenGui, so they're made
  // here: any that are missing. One that's already there is kept (server
  // scripts may already be listening to it); anything else with the name
  // is left alone, with a warning in Studio's Output.
  const remotes = compileLogic(doc)?.remotes ?? []
  if (remotes.length > 0) {
    lines.push(
      "-- The RemoteEvents the UI's script uses, in ReplicatedStorage: any that",
      "-- aren't there yet are made. Anything else already using a name is left",
      '-- alone, with a warning.',
      'local ReplicatedStorage = game:GetService("ReplicatedStorage")',
      `for _, name in ipairs({ ${remotes.map(luauString).join(', ')} }) do`,
      '\tlocal existing = ReplicatedStorage:FindFirstChild(name)',
      '\tif not existing then',
      '\t\tmake("RemoteEvent", ReplicatedStorage, { Name = name })',
      '\telseif not existing:IsA("RemoteEvent") then',
      '\t\twarn(`Udimo: ReplicatedStorage already has a {existing.ClassName} called "{name}", but the UI needs a RemoteEvent with that name. Rename one of them.`)',
      '\tend',
      'end',
      '',
    )
  }

  write(tree, 'game:GetService("StarterGui")')
  lines.push(
    '',
    'game:GetService("Selection"):Set({ made[1] })',
    `print(${luauString(`Udimo: added ${name} to StarterGui`)})`,
  )
  return lines.join('\n') + '\n'
}

export { luauString }
