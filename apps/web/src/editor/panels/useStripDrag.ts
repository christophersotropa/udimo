import { type PointerEvent, useRef, useState } from 'react'
import { blockTextSelection } from '../ui/blockTextSelection.ts'

// Pointer handling for a draggable edge (PanelResizer's, and the code
// preview's): press, move (with the pointer captured,
// so the drag keeps going when the pointer runs ahead of the thin strip),
// let go.
export function useStripDrag<T>(
  begin: (event: PointerEvent<HTMLElement>) => T,
  move: (start: T, event: PointerEvent<HTMLElement>) => void,
) {
  const start = useRef<{ value: T; unblock: () => void } | null>(null)
  const [dragging, setDragging] = useState(false)
  const stop = () => {
    start.current?.unblock()
    start.current = null
    setDragging(false)
  }
  return {
    dragging,
    handlers: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = { value: begin(event), unblock: blockTextSelection() }
        setDragging(true)
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        if (start.current) move(start.current.value, event)
      },
      onPointerUp: stop,
      onLostPointerCapture: stop,
    },
  }
}
