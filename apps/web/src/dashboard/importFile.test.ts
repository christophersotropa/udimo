import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../model/document.ts'
import { serializeProject } from '../model/project.ts'
import { checkImportSize, ImportError, readImport } from './importFile.ts'

describe('readImport', () => {
  it('opens an Udimo project file', () => {
    const doc = createEmptyDocument()
    const read = readImport('Shop.udimo.json', serializeProject(doc))
    expect(read.nodes[read.rootId].className).toBe('ScreenGui')
  })

  it('opens a Studio model file', () => {
    const rbxmx = `<roblox version="4"><Item class="ScreenGui" referent="R1">
      <Properties><string name="Name">ShopGui</string></Properties>
    </Item></roblox>`
    const read = readImport('ShopGui.rbxmx', rbxmx)
    expect(read.nodes[read.rootId].name).toBe('ShopGui')
  })

  it('explains a file it can’t read', () => {
    expect(() => readImport('notes.json', 'hello')).toThrow(ImportError)
    expect(() => readImport('notes.json', 'hello')).toThrow(
      /Couldn’t import notes\.json/,
    )
    expect(() => readImport('model.rbxmx', 'hello')).toThrow(ImportError)
  })
})

describe('checkImportSize', () => {
  it('refuses a file too big to be a GUI', () => {
    expect(() => checkImportSize('a.json', 1024)).not.toThrow()
    expect(() => checkImportSize('a.json', 6 * 1024 * 1024)).toThrow(
      ImportError,
    )
    // Studio files may be bigger than project files.
    expect(() => checkImportSize('a.rbxmx', 6 * 1024 * 1024)).not.toThrow()
  })
})
