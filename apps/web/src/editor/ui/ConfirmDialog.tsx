import { Button } from './Button.tsx'
import { Dialog } from './Dialog.tsx'

// A small "are you sure?" dialog for something that can't be undone, in
// place of the browser's own pop-up: a question, one line on what is lost,
// Cancel and the action in red. Closing it any way (Cancel, Escape, a
// click outside) is a no.
export function ConfirmDialog({
  open,
  title,
  note,
  action,
  onConfirm,
  onClose,
}: {
  open: boolean
  /** The question, like "Delete this comment?". */
  title: string
  /** One line on what is lost. */
  note: string
  /** The red button's word, like "Delete". */
  action: string
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Dialog open={open} onClose={onClose} label={title} width="w-[380px]">
      <div className="p-5">
        <h2 className="text-title font-semibold break-words">{title}</h2>
        <p className="mt-2 text-body text-muted">{note}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button autoFocus onClick={onClose}>
            Cancel
          </Button>
          <Button className="text-danger!" onClick={onConfirm}>
            {action}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
