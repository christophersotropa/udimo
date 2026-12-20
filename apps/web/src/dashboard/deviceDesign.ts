import type { EditorRequest } from '../app/editorRequest.ts'
import type { UiDocument } from '../model/types.ts'
import { loadAutosave } from '../store/autosave.ts'
import { readLink } from '../store/cloudSync.ts'

// The design kept in this browser (the editor's autosave), as the dashboard
// sees it. The editor holds one design at a time: opening another one
// replaces it here. That's fine when it's a cloud project with every change
// saved, but anything else would be lost, so the dashboard asks first.

type Storage = Pick<globalThis.Storage, 'getItem'>

export interface DeviceDesign {
  name: string
  /** How many elements it has (the ScreenGui itself not counted). */
  elements: number
  /** The cloud project it is, when it is one. */
  projectId: string | null
  /** True when opening something else would lose work. */
  unsaved: boolean
}

/** This browser's design, or null when there's none (or no storage). */
export function readDeviceDesign(storage: Storage | null): DeviceDesign | null {
  if (!storage) return null
  const document = loadAutosave(storage)
  if (!document) return null
  const link = readLink(storage)
  const elements = countElements(document)
  return {
    name: document.nodes[document.rootId].name,
    elements,
    projectId: link?.projectId ?? null,
    unsaved: elements > 0 && (!link || link.dirty),
  }
}

/** Whether opening `request` would replace work that isn't saved anywhere. */
export function wouldLoseWork(
  device: DeviceDesign | null,
  request: EditorRequest,
): boolean {
  if (!device?.unsaved) return false
  if (request.kind === 'device') return false
  if (request.kind === 'project' && request.id === device.projectId) {
    return false
  }
  return true
}

function countElements(document: UiDocument): number {
  return Object.keys(document.nodes).length - 1
}
