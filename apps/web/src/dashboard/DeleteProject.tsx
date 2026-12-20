import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '../editor/ui/Button.tsx'
import { Dialog } from '../editor/ui/Dialog.tsx'

// Deleting a project from the dashboard, in two steps: a right-click menu
// on its card with one entry (Delete), then a dialog that asks first. For
// a project someone shared with you, the same two steps say Leave instead.
// Dashboard.tsx owns what gets deleted; these two only draw and ask.

/** Where a card's menu was opened, in window pixels. */
export interface MenuPoint {
  x: number
  y: number
}

// The right-click menu. It closes on a click outside, Escape, scrolling,
// or the window changing, like the editor's own (menus/ContextMenu.tsx).
export function CardMenu({
  at,
  action = 'Delete',
  onDelete,
  onClose,
}: {
  at: MenuPoint
  /** The entry's word: Delete, or Leave for a shared project. */
  action?: string
  onDelete: () => void
  onClose: () => void
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  // At the pointer, moved in if it would stick out of the window (worked
  // out after it's drawn and measured).
  const [position, setPosition] = useState({ left: at.x, top: at.y })
  useLayoutEffect(() => {
    const box = boxRef.current?.getBoundingClientRect()
    if (!box) return
    setPosition({
      left: Math.max(8, Math.min(at.x, window.innerWidth - box.width - 8)),
      top: Math.max(8, Math.min(at.y, window.innerHeight - box.height - 8)),
    })
  }, [at.x, at.y])

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!boxRef.current?.contains(event.target as Node)) onClose()
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onClose, true)
    window.addEventListener('resize', onClose)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onClose, true)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])

  return (
    <div
      ref={boxRef}
      role="menu"
      style={position}
      className="fixed z-[100] w-40 rounded bg-raised py-1 shadow-2xl shadow-black/50 ring-1 ring-line"
    >
      <button
        type="button"
        role="menuitem"
        autoFocus
        onClick={onDelete}
        className="flex h-6 w-full items-center px-3 text-left text-body text-danger hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
      >
        {action}
      </button>
    </div>
  )
}

// The question before a delete. `onConfirm` does the deleting: while it
// runs the buttons wait, and if it fails its message is shown here.
export function DeleteDialog({
  name,
  action = 'Delete',
  note,
  onConfirm,
  onClose,
}: {
  /** The project's name, or null when the dialog is closed. */
  name: string | null
  /** The verb asked about: Delete, or Leave for a shared project. */
  action?: 'Delete' | 'Leave'
  /** One line on what is lost. */
  note: string
  onConfirm: () => Promise<void>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function close() {
    if (busy) return
    setError(null)
    onClose()
  }
  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
    } catch (thrown) {
      setError(
        thrown instanceof Error
          ? thrown.message
          : 'That didn’t work. Check your connection.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={name !== null}
      onClose={close}
      label={`${action} project`}
      width="w-[380px]"
    >
      <div className="p-5">
        <h2 className="text-title font-semibold break-words">
          {action} “{name}”?
        </h2>
        <p className="mt-2 text-body text-muted">{note}</p>
        {error && (
          <p role="alert" className="mt-2 text-body text-danger">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button autoFocus onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            className="text-danger!"
            onClick={() => void confirm()}
            disabled={busy}
          >
            {busy ? (action === 'Leave' ? 'Leaving…' : 'Deleting…') : action}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
