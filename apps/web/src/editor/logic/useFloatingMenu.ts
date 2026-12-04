import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

// What the logic graph's floating menus share (the Add node menu and the
// element picker): they open at a point on the page, move in if they'd
// stick out of the window, and close on a click outside, Escape, or the
// window changing. Put `boxRef` on the menu's box and `position` in its
// style (it uses position: fixed).
export function useFloatingMenu(x: number, y: number, onClose: () => void) {
  const boxRef = useRef<HTMLDivElement>(null)
  // At the point, moved in once it's drawn and can be measured (like the
  // right-click menu).
  const [position, setPosition] = useState({ left: x, top: y })
  useLayoutEffect(() => {
    const box = boxRef.current?.getBoundingClientRect()
    if (!box) return
    setPosition({
      left: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - box.height - 8)),
    })
  }, [x, y])

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!boxRef.current?.contains(event.target as Node)) onClose()
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onClose)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])

  return { boxRef, position }
}

// Arrow keys move a highlight through `count` items (wrapping round), and
// Enter picks the highlighted one. For a menu's onKeyDown.
export function menuKeys(
  event: ReactKeyboardEvent,
  count: number,
  setHighlight: (update: (i: number) => number) => void,
  pick: () => void,
) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    setHighlight((i) => (i + step + count) % Math.max(1, count))
  } else if (event.key === 'Enter') {
    event.preventDefault()
    pick()
  }
}
