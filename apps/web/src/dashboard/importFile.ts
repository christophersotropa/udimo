import { importRbxmx, RbxmxError } from '../import/toDocument.ts'
import { parseProject, ProjectFileError } from '../model/project.ts'
import type { UiDocument } from '../model/types.ts'

// Importing a file from the dashboard: an Udimo project (.udimo.json) or a
// model saved from Roblox Studio (.rbxmx). Either becomes a design the
// editor can open. Plain TypeScript, tested in importFile.test.ts.

/** What the file picker offers. */
export const IMPORT_ACCEPT = '.json,application/json,.rbxmx,.rbxm'

// The same limits as the editor's own Open and Import (projectFiles.ts):
// a bigger file is a wrong pick, refused before it can freeze the tab.
const MAX_PROJECT_BYTES = 5 * 1024 * 1024
const MAX_MODEL_BYTES = 20 * 1024 * 1024

export class ImportError extends Error {}

/** True for a Studio model file, going by its name. */
const isModel = (name: string) => /\.rbxmx?$/i.test(name)

/** Refuses a file that's too big, before it's read. */
export function checkImportSize(name: string, bytes: number) {
  if (bytes > (isModel(name) ? MAX_MODEL_BYTES : MAX_PROJECT_BYTES)) {
    throw new ImportError(`${name} is too big to be a GUI.`)
  }
}

/**
 * The design in a file's text. A Studio file holding elements with no
 * ScreenGui (a Frame saved on its own) comes in wrapped in a new one.
 */
export function readImport(name: string, text: string): UiDocument {
  try {
    return isModel(name) ? importRbxmx(text).document : parseProject(text)
  } catch (error) {
    const reason =
      error instanceof RbxmxError || error instanceof ProjectFileError
        ? error.message
        : 'It could not be read.'
    throw new ImportError(`Couldn’t import ${name}. ${reason}`)
  }
}
