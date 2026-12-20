import { CloseIcon } from '../panels/icons.tsx'
import { IconButton } from '../ui/Button.tsx'

// A piece the cloud dialogs share.

/** A dialog's title row, with its close button. */
export function Header({
  title,
  onClose,
}: {
  title: string
  onClose: () => void
}) {
  return (
    <div className="flex items-center justify-between border-b border-line py-2.5 pr-3 pl-5">
      <h2 className="text-title font-semibold">{title}</h2>
      <IconButton label="Close" onClick={onClose}>
        <CloseIcon size={14} />
      </IconButton>
    </div>
  )
}
