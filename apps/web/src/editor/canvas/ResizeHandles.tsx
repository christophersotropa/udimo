import type { CSSProperties } from 'react'
import type { Corner, Handle } from '../../lib/resize.ts'

// The 8 handles: 4 corners and the middle of each edge.
const HANDLES: Handle[] = [
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
]

// The mouse cursor that shows which way each handle resizes.
function cursorFor({ x, y }: Handle): string {
  if (x === 0) return 'ns-resize' // top or bottom edge: up/down
  if (y === 0) return 'ew-resize' // left or right edge: left/right
  return x === y ? 'nwse-resize' : 'nesw-resize' // corners: diagonal
}

// Small selection-coloured squares drawn inside the selected element, centered on its
// edges. Each handle is 13 screen pixels (easy to grab) but transparent,
// with only a 7-pixel square painted in its middle. Sizes are divided by
// --canvas-scale, so they stay the same on screen at any zoom.
// useCanvasPointer finds them by their data-handle-x / data-handle-y.
export function ResizeHandles() {
  return HANDLES.map((handle) => {
    const style: CSSProperties = {
      position: 'absolute',
      // -1 -> 0%, 0 -> 50%, 1 -> 100%: the left edge, middle or right edge.
      left: `${((handle.x + 1) / 2) * 100}%`,
      top: `${((handle.y + 1) / 2) * 100}%`,
      width: 'calc(13px / var(--canvas-scale))',
      height: 'calc(13px / var(--canvas-scale))',
      transform: 'translate(-50%, -50%)',
      // A one-colour "gradient" is the simplest way to paint a smaller
      // square in the middle of a box.
      background:
        'linear-gradient(var(--color-select), var(--color-select)) center / calc(7px / var(--canvas-scale)) calc(7px / var(--canvas-scale)) no-repeat',
      cursor: cursorFor(handle),
      zIndex: 10_000, // above the element's own children
    }
    return (
      <div
        key={`${handle.x},${handle.y}`}
        data-handle-x={handle.x}
        data-handle-y={handle.y}
        style={style}
      />
    )
  })
}

const CORNERS: Corner[] = [
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 1 },
  { x: -1, y: 1 },
]

// Rounding handles: one set in from each corner of the selected element,
// by its corner radius (or a little, if it has none). Each is a 22-screen-
// pixel area whose dot only shows while the pointer is over it, so it
// appears as you hover round a corner; drag it in to round the corners
// (a UICorner, added if there isn't one). useCanvasPointer finds them by
// their data-radius-x / data-radius-y. `radius` is in game pixels.
export function RadiusHandles({ radius }: { radius: number }) {
  // Never closer to the corner than the resize handle there.
  const inset = `max(${radius}px, calc(16px / var(--canvas-scale)))`
  return CORNERS.map((corner) => (
    <div
      key={`${corner.x},${corner.y}`}
      data-radius-x={corner.x}
      data-radius-y={corner.y}
      title="Drag to round the corners"
      className="radius-handle"
      style={{
        position: 'absolute',
        left: corner.x === -1 ? inset : `calc(100% - ${inset})`,
        top: corner.y === -1 ? inset : `calc(100% - ${inset})`,
        width: 'calc(22px / var(--canvas-scale))',
        height: 'calc(22px / var(--canvas-scale))',
        transform: 'translate(-50%, -50%)',
        cursor: 'pointer',
        zIndex: 10_000,
      }}
    />
  ))
}
