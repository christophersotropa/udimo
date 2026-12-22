import { Button } from './Button.tsx'
import { Dialog } from './Dialog.tsx'

// The warning before a design is replaced by another one (a new project,
// an opened file, a cloud project): what's on screen would be lost. Used
// by the editor (ReplaceWarning, below confirmReplace.ts) and by the
// dashboard's cards.
export function ReplaceDialog({
  name,
  onSaveCopy,
  onConfirm,
  onClose,
}: {
  /** The design that would be lost, or null when the dialog is closed. */
  name: string | null
  /** Downloads the design as a file first, where that's possible. */
  onSaveCopy?: () => void
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Dialog
      open={name !== null}
      onClose={onClose}
      label="Replace this design"
      width="w-[400px]"
    >
      <div className="p-5">
        <h2 className="text-title font-semibold break-words">
          Replace “{name}”?
        </h2>
        <p className="mt-2 text-body text-muted">
          Work that isn’t saved anywhere else will be lost. This can’t be
          undone.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          {onSaveCopy && (
            <Button variant="ghost" className="mr-auto" onClick={onSaveCopy}>
              Save a copy
            </Button>
          )}
          <Button autoFocus onClick={onClose}>
            Cancel
          </Button>
          <Button className="text-danger!" onClick={onConfirm}>
            Replace
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
