import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  type Corner,
  dragRadius,
  type Handle,
  type HandleSide,
  type ResizeStart,
  resizeBox,
} from '../../lib/resize.ts'
import { addOffset } from '../../lib/udim2.ts'
import { resolveProps } from '../../model/defaults.ts'
import {
  absoluteBox,
  type Box,
  cornerRadiusPixels,
  drawnScale,
  isLaidOut,
} from '../../model/layout.ts'
import { boxBetween, elementsInBox } from '../../model/marquee.ts'
import { topLevelNodes } from '../../model/tree.ts'
import type { NodeId, UDim2 } from '../../model/types.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { shownDocument } from './shownDocument.ts'
import {
  type Guide,
  type SnapContext,
  snapContext,
  snapMove,
  snapResize,
} from '../../model/snap.ts'
import { currentView, screenOf, useViewStore } from '../../store/viewStore.ts'

// How far (in screen pixels) the pointer must move before a click becomes a
// drag, so a slightly shaky click doesn't nudge anything.
const DRAG_THRESHOLD = 3

// How close (in screen pixels) an edge must come to a line to snap to it.
// Divided by the zoom, so it feels the same at every zoom.
const SNAP_DISTANCE = 6

// Guides are worked out relative to the parent's content area; the overlay
// draws them relative to the whole screen.
function onScreen(guides: Guide[], origin: { x: number; y: number }): Guide[] {
  return guides.map((guide) => {
    const [along, across] =
      guide.axis === 'x' ? [origin.x, origin.y] : [origin.y, origin.x]
    return {
      ...guide,
      position: guide.position + along,
      from: guide.from + across,
      to: guide.to + across,
    }
  })
}

// Where the pointer is, in game pixels from the screen's top-left corner.
// The canvas area (the element with the pointer handlers) holds the zoomed
// screen at the view's position, so: from the area's corner, less where
// the screen sits in it, divided by the zoom.
function gamePoint(event: ReactPointerEvent<HTMLElement>) {
  const area = event.currentTarget.getBoundingClientRect()
  const view = currentView(useViewStore.getState())
  return {
    x: (event.clientX - area.left - view.x) / view.zoom,
    y: (event.clientY - area.top - view.y) / view.zoom,
  }
}

// What a drag does: move the selection, resize one element, pan the view,
// or draw a selection box.
// The `kind` field tells them apart: this is called a "discriminated union".
type DragAction =
  | {
      kind: 'move'
      // Where each dragged element was when the drag began.
      startPositions: Map<NodeId, UDim2>
      // For each, how many times bigger its parent's space is drawn (the
      // parents' UIScale): a pointer move is divided by it, so the element
      // follows the pointer exactly.
      units: Map<NodeId, number>
      // What to snap to (null if the elements have different parents, or
      // they're inside a scaled element; see onPointerMove).
      snap: SnapContext | null
    }
  | {
      kind: 'resize'
      id: NodeId
      handle: Handle
      start: ResizeStart
      // How many times bigger the element is drawn (its own UIScale and its
      // parents'): a pointer move is divided by it.
      unit: number
      snap: SnapContext | null
    }
  | {
      kind: 'radius'
      // Rounding the corners with a corner's rounding handle (one radius
      // for all four, as UICorner has).
      id: NodeId
      corner: Corner
      start: number // the radius when the drag began, in pixels
      width: number // the element's size, for the largest radius
      height: number
      unit: number // as for resize
    }
  | {
      kind: 'marquee'
      // Where the box began, in game pixels (so it stays put on the design
      // if the view is scrolled mid-drag).
      start: { x: number; y: number }
      // What was selected before: Shift + drag adds to it.
      base: NodeId[]
    }
  | {
      kind: 'pan'
      // Where the pointer was at the last move. Panning isn't undone and
      // isn't rounded, so it can simply follow each move.
      lastX: number
      lastY: number
    }

// A drag in progress: where the pointer started, plus what it's doing.
type Drag = DragAction & {
  pointerId: number
  startX: number
  startY: number
  started: boolean
}

// Click, Shift-click, drag to move, drag a handle to resize, drag across
// empty space to select with a box, and pan with the middle button or
// Space + drag. "Pointer" events cover mouse, pen and touch with one API.
// `scale` is the canvas zoom, used to turn screen pixels into game pixels.
// Also returns the cursor to show, and the selection box to draw (null
// when there isn't one), in game pixels.
export function useCanvasPointer(scale: number) {
  // A ref holds the drag in progress without re-rendering on every move.
  const drag = useRef<Drag | null>(null)
  // Space held down (for Space + drag panning), and whether the pointer is
  // over the canvas. Refs, so the event handlers always see the latest.
  const spaceHeld = useRef(false)
  const overCanvas = useRef(false)
  // The same two facts as state, just to pick the cursor.
  const [spaceDown, setSpaceDown] = useState(false)
  const [panning, setPanning] = useState(false)
  const [marquee, setMarquee] = useState<Box | null>(null)
  const handTool = useViewStore((state) => state.tool === 'hand')

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.code !== 'Space') return
      const target = event.target as HTMLElement
      if (target.closest('input, textarea, select, [contenteditable="true"]')) {
        return // typing a space
      }
      // Over the canvas, Space means "pan", not "press the focused button".
      if (overCanvas.current) event.preventDefault()
      spaceHeld.current = true
      setSpaceDown(true)
    }
    function onKeyUp(event: KeyboardEvent) {
      if (event.code !== 'Space') return
      spaceHeld.current = false
      setSpaceDown(false)
    }
    // Switching windows while holding Space never sends the keyup.
    function onBlur() {
      spaceHeld.current = false
      setSpaceDown(false)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  function beginDrag(
    event: ReactPointerEvent<HTMLElement>,
    action: DragAction,
  ) {
    drag.current = {
      ...action,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      started: false,
    }
    // "Capture" keeps sending this pointer's events to us even if it leaves
    // the canvas, so a fast drag doesn't get lost.
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    // Clicks inside the canvas text editor are for placing the caret and
    // selecting text: no selecting elements, dragging or panning.
    if ((event.target as Element).closest('[data-text-editor]')) return

    // ---- Pan: the middle button, or the left button with Space held or
    // the hand tool chosen.
    if (
      event.button === 1 ||
      (event.button === 0 &&
        (spaceHeld.current || useViewStore.getState().tool === 'hand'))
    ) {
      event.preventDefault() // stops the browser's middle-click scrolling
      beginDrag(event, {
        kind: 'pan',
        lastX: event.clientX,
        lastY: event.clientY,
      })
      setPanning(true)
      return
    }
    if (event.button !== 0) return // otherwise, left button only
    const clicked = event.target as Element

    // If a Properties box is mid-edit, finish it now: blurring it saves the
    // typed value to the element it belongs to, before the selection changes.
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }

    // ---- A rounding handle? (Set in from each corner of the selected
    // element, see RadiusHandles.)
    const radiusEl = clicked.closest<HTMLElement>('[data-radius-x]')
    const radiusOwner = radiusEl?.closest<HTMLElement>('[data-node-id]')
    if (radiusEl && radiusOwner?.dataset.nodeId) {
      const id = radiusOwner.dataset.nodeId
      const doc = shownDocument()
      const screen = screenOf(useViewStore.getState())
      const box = absoluteBox(doc, id, screen)
      beginDrag(event, {
        kind: 'radius',
        id,
        corner: {
          x: Number(radiusEl.dataset.radiusX) as Corner['x'],
          y: Number(radiusEl.dataset.radiusY) as Corner['y'],
        },
        start: cornerRadiusPixels(doc, id, screen),
        width: box.width,
        height: box.height,
        unit: drawnScale(doc, id, screen),
      })
      return
    }

    // ---- A resize handle? (They sit inside the selected element.)
    const handleEl = clicked.closest<HTMLElement>('[data-handle-x]')
    const handleOwner = handleEl?.closest<HTMLElement>('[data-node-id]')
    if (handleEl && handleOwner?.dataset.nodeId) {
      const id = handleOwner.dataset.nodeId
      const doc = shownDocument()
      const p = resolveProps(doc.nodes[id])
      const screen = screenOf(useViewStore.getState())
      const unit = drawnScale(doc, id, screen)
      beginDrag(event, {
        kind: 'resize',
        id,
        unit,
        // Snapping works in the parent's own pixels, but its guide lines
        // would be drawn unscaled, in the wrong place: off inside a
        // scaled element.
        snap: unit === 1 ? snapContext(doc, [id], screen) : null,
        handle: {
          x: Number(handleEl.dataset.handleX) as HandleSide,
          y: Number(handleEl.dataset.handleY) as HandleSide,
        },
        start: {
          size: p.Size,
          position: p.Position,
          anchorPoint: p.AnchorPoint,
          // offsetWidth is the size before the canvas shrink: game pixels.
          pixelWidth: handleOwner.offsetWidth,
          pixelHeight: handleOwner.offsetHeight,
        },
      })
      return
    }

    // ---- An element? Each one carries data-node-id. closest() walks up from
    // what was clicked to the nearest one: the innermost element.
    const id = clicked.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId
    const store = useDocumentStore.getState()

    if (!id) {
      // Empty space: a click clears the selection (Shift keeps it), and a
      // drag from here draws a selection box.
      if (!event.shiftKey) store.clearSelection()
      beginDrag(event, {
        kind: 'marquee',
        start: gamePoint(event),
        base: useDocumentStore.getState().selection,
      })
      return
    }

    if (event.shiftKey) {
      store.select(id, true)
    } else if (!store.selection.includes(id)) {
      // Clicking an already-selected element keeps the selection, so you can
      // drag several elements at once.
      store.select(id)
    }

    const { selection } = useDocumentStore.getState()
    const doc = shownDocument()
    if (!selection.includes(id)) return // Shift-click just unselected it

    const startPositions = new Map<NodeId, UDim2>()
    const units = new Map<NodeId, number>()
    const screen = screenOf(useViewStore.getState())
    for (const nodeId of topLevelNodes(doc, selection)) {
      // A locked element picked in the Explorer stays put when you drag others.
      if (doc.nodes[nodeId].locked) continue
      // A layout ignores Position, so dragging would only make invisible,
      // confusing edits. Reorder laid-out children in the Explorer instead.
      if (isLaidOut(doc, nodeId)) continue
      startPositions.set(nodeId, resolveProps(doc.nodes[nodeId]).Position)
      const parentId = doc.nodes[nodeId].parentId!
      units.set(nodeId, drawnScale(doc, parentId, screen))
    }
    const scaled = [...units.values()].some((unit) => unit !== 1)
    beginDrag(event, {
      kind: 'move',
      startPositions,
      units,
      // Off inside a scaled element (see resize above).
      snap: scaled
        ? null
        : snapContext(doc, [...startPositions.keys()], screen),
    })
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const current = drag.current
    if (!current || event.pointerId !== current.pointerId || scale === 0) return

    if (current.kind === 'pan') {
      useViewStore
        .getState()
        .panBy(event.clientX - current.lastX, event.clientY - current.lastY)
      current.lastX = event.clientX
      current.lastY = event.clientY
      return
    }

    const screenDx = event.clientX - current.startX
    const screenDy = event.clientY - current.startY
    if (!current.started && Math.hypot(screenDx, screenDy) < DRAG_THRESHOLD) {
      return
    }

    // A selection box changes only the selection, never the document, so
    // it needs no undo step: select whatever the box touches right now.
    if (current.kind === 'marquee') {
      current.started = true
      const box = boxBetween(current.start, gamePoint(event))
      setMarquee(box)
      const { setSelection } = useDocumentStore.getState()
      const hits = elementsInBox(
        shownDocument(),
        box,
        screenOf(useViewStore.getState()),
      )
      setSelection([...current.base, ...hits])
      return
    }

    const { updateProps, beginGroup } = useDocumentStore.getState()
    if (!current.started) {
      current.started = true
      // The many small moves of one drag become a single undo step.
      beginGroup()
    }

    // Always measure from where the drag began, not from the last move, so
    // rounding to whole pixels never adds up into drift.
    let dx = screenDx / scale
    let dy = screenDy / scale

    // Rounding: one radius for every corner, in pixels. The first move
    // adds a UICorner if there isn't one (in the same undo step).
    if (current.kind === 'radius') {
      const radius = dragRadius(
        current.start,
        current.corner,
        dx / current.unit,
        dy / current.unit,
        current.width,
        current.height,
      )
      const { document, addModifier, updateModifier } =
        useDocumentStore.getState()
      if (!document.nodes[current.id]?.modifiers?.UICorner) {
        addModifier(current.id, 'UICorner')
      }
      updateModifier(current.id, 'UICorner', {
        CornerRadius: { s: 0, o: radius },
      })
      return
    }

    // Snap, unless snapping is off or Cmd/Ctrl is held to place freely.
    const snapOn = useViewStore.getState().snapping
    const snap = !snapOn || event.metaKey || event.ctrlKey ? null : current.snap
    const { setGuides } = useViewStore.getState()
    const threshold = SNAP_DISTANCE / scale

    if (current.kind === 'move') {
      if (snap) {
        const { start } = snap
        const where = { ...start, x: start.x + dx, y: start.y + dy }
        const snapped = snapMove(where, snap.targets, threshold)
        dx += snapped.dx
        dy += snapped.dy
        setGuides(onScreen(snapped.guides, snap.origin))
      } else {
        setGuides([])
      }
      for (const [id, start] of current.startPositions) {
        const unit = current.units.get(id) ?? 1
        updateProps(id, { Position: addOffset(start, dx / unit, dy / unit) })
      }
    } else {
      if (snap) {
        // Where the box would be with the dragged edges moved by (dx, dy).
        const { start } = snap
        const { x: sideX, y: sideY } = current.handle
        const where = {
          x: sideX === -1 ? start.x + dx : start.x,
          y: sideY === -1 ? start.y + dy : start.y,
          width: start.width + sideX * dx,
          height: start.height + sideY * dy,
        }
        const snapped = snapResize(
          where,
          current.handle,
          snap.targets,
          threshold,
        )
        dx += snapped.dx
        dy += snapped.dy
        setGuides(onScreen(snapped.guides, snap.origin))
      } else {
        setGuides([])
      }
      const { size, position } = resizeBox(
        current.start,
        current.handle,
        dx / current.unit,
        dy / current.unit,
      )
      updateProps(current.id, { Size: size, Position: position })
    }
  }

  function endDrag(event: ReactPointerEvent<HTMLElement>) {
    if (drag.current?.pointerId !== event.pointerId) return
    if (drag.current.started) useDocumentStore.getState().endGroup()
    if (drag.current.kind === 'pan') setPanning(false)
    setMarquee(null)
    useViewStore.getState().setGuides([]) // guides only show mid-drag
    drag.current = null
  }

  return {
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onPointerEnter: () => {
        overCanvas.current = true
      },
      onPointerLeave: () => {
        overCanvas.current = false
      },
    },
    // A hand while Space is held or the hand tool is on, a closed hand
    // while panning.
    cursor: panning ? 'grabbing' : spaceDown || handTool ? 'grab' : undefined,
    marquee,
  }
}
