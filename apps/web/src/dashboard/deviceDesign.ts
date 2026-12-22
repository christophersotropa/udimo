import type { EditorRequest } from '../app/editorRequest.ts'
import type { UiDocument } from '../model/types.ts'
import { LOCAL_COMMENTS_KEY } from '../lib/localComments.ts'
import { AUTOSAVE_KEY, loadAutosave, writeAutosave } from '../store/autosave.ts'
import { CLOUD_LINK_KEY, readLink } from '../store/cloudSync.ts'

// The design kept in this browser (the editor's autosave), as the dashboard
// sees it. The editor holds one design at a time: opening another one
// replaces it here. That's fine when it's a cloud project with every change
// saved, but anything else would be lost, so the dashboard asks first.

type Storage = Pick<globalThis.Storage, 'getItem'>

export interface DeviceDesign {
  name: string
  /** The design itself, for its card's picture. */
  document: UiDocument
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
    document,
    elements,
    projectId: link?.projectId ?? null,
    unsaved: elements > 0 && (!link || link.dirty),
  }
}

/** Whether opening `request` would replace work that isn't saved anywhere. */
export function wouldLoseWork(
  device: Pick<DeviceDesign, 'unsaved' | 'projectId'> | null,
  request: EditorRequest,
): boolean {
  if (!device?.unsaved) return false
  if (request.kind === 'device') return false
  if (request.kind === 'project' && request.id === device.projectId) {
    return false
  }
  return true
}

/**
 * Deletes this browser's design. The next visit to the editor starts as a
 * first visit does.
 */
export function forgetDeviceDesign(
  storage: Pick<globalThis.Storage, 'removeItem'>,
) {
  storage.removeItem(AUTOSAVE_KEY)
  storage.removeItem(CLOUD_LINK_KEY)
}

/**
 * Forgets which cloud project this browser's design is (after that project
 * was deleted). The design itself stays, now only on this device.
 */
export function unlinkDeviceDesign(
  storage: Pick<globalThis.Storage, 'removeItem'>,
) {
  storage.removeItem(CLOUD_LINK_KEY)
}

/**
 * Makes `document` this browser's design (an imported file, say), so the
 * editor opens it. It's a new local design: not a cloud project, and the
 * old design's local comments don't belong to it.
 */
export function storeDeviceDesign(
  storage: Pick<globalThis.Storage, 'setItem' | 'removeItem'>,
  document: UiDocument,
) {
  writeAutosave(storage, document)
  storage.removeItem(CLOUD_LINK_KEY)
  storage.removeItem(LOCAL_COMMENTS_KEY)
}

function countElements(document: UiDocument): number {
  return Object.keys(document.nodes).length - 1
}
