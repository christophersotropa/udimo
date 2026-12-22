import { describe, expect, it } from 'vitest'
import { createSampleDocument } from '../app/sampleDocument.ts'
import { createEmptyDocument } from '../model/document.ts'
import { serializeProject } from '../model/project.ts'
import { AUTOSAVE_KEY } from '../store/autosave.ts'
import { CLOUD_LINK_KEY } from '../store/cloudSync.ts'
import {
  forgetDeviceDesign,
  readDeviceDesign,
  storeDeviceDesign,
  unlinkDeviceDesign,
  wouldLoseWork,
} from './deviceDesign.ts'

function storageWith(values: Record<string, string>) {
  return { getItem: (key: string) => values[key] ?? null }
}
const link = (dirty: boolean) =>
  JSON.stringify({
    projectId: 'p1',
    ownerId: 'u1',
    updatedAt: '2026-12-19T10:00:00Z',
    dirty,
  })
const sample = serializeProject(createSampleDocument())

describe('readDeviceDesign', () => {
  it('is null with no storage or no design', () => {
    expect(readDeviceDesign(null)).toBeNull()
    expect(readDeviceDesign(storageWith({}))).toBeNull()
  })

  it('describes a design that is only on this device', () => {
    const device = readDeviceDesign(storageWith({ [AUTOSAVE_KEY]: sample }))
    expect(device).toMatchObject({
      name: 'ShopGui',
      projectId: null,
      unsaved: true,
    })
    expect(device?.elements).toBeGreaterThan(0)
  })

  it('counts an empty ScreenGui as nothing to lose', () => {
    const empty = serializeProject(createEmptyDocument())
    const device = readDeviceDesign(storageWith({ [AUTOSAVE_KEY]: empty }))
    expect(device).toMatchObject({ elements: 0, unsaved: false })
  })

  it('knows a cloud project with every change saved', () => {
    const device = readDeviceDesign(
      storageWith({ [AUTOSAVE_KEY]: sample, [CLOUD_LINK_KEY]: link(false) }),
    )
    expect(device).toMatchObject({ projectId: 'p1', unsaved: false })
  })

  it('knows a cloud project with changes not saved yet', () => {
    const device = readDeviceDesign(
      storageWith({ [AUTOSAVE_KEY]: sample, [CLOUD_LINK_KEY]: link(true) }),
    )
    expect(device).toMatchObject({ projectId: 'p1', unsaved: true })
  })
})

describe('wouldLoseWork', () => {
  const unsaved = {
    name: 'ShopGui',
    elements: 4,
    projectId: 'p1',
    unsaved: true,
  }

  it('is false when nothing is unsaved', () => {
    expect(wouldLoseWork(null, { kind: 'blank' })).toBe(false)
    expect(
      wouldLoseWork({ ...unsaved, unsaved: false }, { kind: 'blank' }),
    ).toBe(false)
  })

  it('is false when opening the same design', () => {
    expect(wouldLoseWork(unsaved, { kind: 'device' })).toBe(false)
    expect(wouldLoseWork(unsaved, { kind: 'project', id: 'p1' })).toBe(false)
  })

  it('is true when something else would replace unsaved work', () => {
    expect(wouldLoseWork(unsaved, { kind: 'blank' })).toBe(true)
    expect(wouldLoseWork(unsaved, { kind: 'template', id: 'shop' })).toBe(true)
    expect(wouldLoseWork(unsaved, { kind: 'project', id: 'p2' })).toBe(true)
  })
})

describe('deleting', () => {
  // A storage that can be read and removed from, starting with a cloud
  // project open on this device.
  function linkedStorage() {
    const values: Record<string, string> = {
      [AUTOSAVE_KEY]: sample,
      [CLOUD_LINK_KEY]: link(false),
    }
    return {
      getItem: (key: string) => values[key] ?? null,
      removeItem: (key: string) => {
        delete values[key]
      },
    }
  }

  it('storeDeviceDesign makes a design this device’s own', () => {
    const storage = {
      ...linkedStorage(),
      setItem(key: string, value: string) {
        this.removeItem(key)
        Object.assign(written, { [key]: value })
      },
    }
    const written: Record<string, string> = {}
    const read = { getItem: (key: string) => written[key] ?? null }
    const doc = readDeviceDesign(linkedStorage())!.document
    storeDeviceDesign(storage, doc)
    // Kept as the design, and no longer tied to the cloud project.
    expect(readDeviceDesign(read)).toMatchObject({
      name: 'ShopGui',
      projectId: null,
    })
    expect(storage.getItem(CLOUD_LINK_KEY)).toBeNull()
  })

  it('forgetDeviceDesign leaves no design behind', () => {
    const storage = linkedStorage()
    forgetDeviceDesign(storage)
    expect(readDeviceDesign(storage)).toBeNull()
  })

  it('unlinkDeviceDesign keeps the design, now only on this device', () => {
    const storage = linkedStorage()
    unlinkDeviceDesign(storage)
    expect(readDeviceDesign(storage)).toMatchObject({
      name: 'ShopGui',
      projectId: null,
      unsaved: true,
    })
  })
})
