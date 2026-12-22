import { useShallow } from 'zustand/react/shallow'
import type { Person } from '../../cloud/presence.ts'
import { resolveProps } from '../../model/defaults.ts'
import { visualBox } from '../../model/layout.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { POINTER_EVERY_MS, usePresence } from '../../store/presence.ts'
import { currentView, screenOf, useViewStore } from '../../store/viewStore.ts'

// The other people in the project, on your canvas: an outline in each
// person's colour around what they have selected, and their pointer with
// their name beside it (store/presence.ts keeps both up to date).
//
// Separate components, because they're drawn in different places: outlines
// inside the game screen (in game pixels, zoomed with it), pointers on the
// canvas area around it (so they stay one size at any zoom), and pointers
// over the logic graph for the people on the Logic side.

/** Each person who is here, paired with what they last sent. */
function usePeoplePointers() {
  const people = usePresence((state) => state.people)
  const pointers = usePresence((state) => state.pointers)
  return people.flatMap((person) => {
    const pointer = pointers[person.userId]
    return pointer ? [{ person, pointer }] : []
  })
}

/** Outlines around the other people's selections. Goes in CanvasOverlay. */
export function RemoteSelections() {
  const entries = usePeoplePointers()
  const selecting = entries.filter((entry) => entry.pointer.selection.length)
  // Nobody else has anything selected: don't even watch the document.
  if (selecting.length === 0) return null
  return selecting.map(({ person, pointer }) => (
    <SelectionOutlines
      key={person.userId}
      person={person}
      ids={pointer.selection}
    />
  ))
}

function SelectionOutlines({ person, ids }: { person: Person; ids: string[] }) {
  const screen = useViewStore(screenOf)
  // The boxes of their selected elements, as drawn on your screen. An id
  // you don't have (they just added it) or a hidden element is skipped.
  // Each box is written as "x,y,width,height" so an unchanged box is the
  // same text, and an edit elsewhere doesn't redraw these.
  const boxes = useDocumentStore(
    useShallow((state) =>
      ids.flatMap((id) => {
        const node = state.document.nodes[id]
        if (!node || id === state.document.rootId) return []
        if (!resolveProps(node).Visible) return []
        const box = visualBox(state.document, id, screen)
        return [`${box.x},${box.y},${box.width},${box.height}`]
      }),
    ),
  )
  return boxes.map((text, index) => {
    const [x, y, width, height] = text.split(',').map(Number)
    return (
      <div
        key={index}
        className="absolute"
        style={{
          left: x,
          top: y,
          width,
          height,
          // 2 screen pixels at any zoom, like your own selection outline.
          outline: `calc(2px / var(--canvas-scale)) solid ${person.color}`,
        }}
      >
        {/* Their name on the first element only, above its corner. Scaled
            by 1 / zoom so it stays the same size on screen. */}
        {index === 0 && (
          <span
            className="absolute bottom-full left-0 mb-px rounded-t-sm px-1 text-note whitespace-nowrap text-select-ink"
            style={{
              backgroundColor: person.color,
              transformOrigin: 'bottom left',
              transform: 'scale(calc(1 / var(--canvas-scale)))',
            }}
          >
            {person.name}
          </span>
        )}
      </div>
    )
  })
}

/**
 * The other people's pointers. Goes in the canvas area, beside the game
 * screen. Only people looking at the same device screen as you are shown:
 * a position on a phone screen means nothing on a desktop one.
 */
export function RemoteCursors() {
  const entries = usePeoplePointers()
  const device = useViewStore((state) => state.device)
  const view = useViewStore(useShallow(currentView))
  return entries.map(({ person, pointer }) => {
    if (!pointer.at || pointer.side !== 'design') return null
    if (pointer.device !== device) return null
    // Game pixels to canvas-area pixels: zoomed, then moved to where the
    // screen sits.
    const left = view.x + pointer.at.x * view.zoom
    const top = view.y + pointer.at.y * view.zoom
    return <Cursor key={person.userId} person={person} left={left} top={top} />
  })
}

/**
 * The pointers of the people on the Logic side, for the graph. `view` is
 * the graph's own pan and zoom (React Flow's viewport): a position in the
 * graph's coordinates is zoomed, then moved by the pan. Everyone shares
 * one graph, so there's no device to match.
 */
export function RemoteGraphCursors({
  view,
}: {
  view: { x: number; y: number; zoom: number }
}) {
  const entries = usePeoplePointers()
  return entries.map(({ person, pointer }) => {
    if (!pointer.at || pointer.side !== 'logic') return null
    return (
      <Cursor
        key={person.userId}
        person={person}
        left={view.x + pointer.at.x * view.zoom}
        top={view.y + pointer.at.y * view.zoom}
      />
    )
  })
}

// One person's pointer: an arrow in their colour with their name beside
// it, at (left, top) in the pixels of the area it's drawn in.
function Cursor({
  person,
  left,
  top,
}: {
  person: Person
  left: number
  top: number
}) {
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none absolute top-0 left-0 z-10"
        style={{
          transform: `translate(${left}px, ${top}px)`,
          // Positions arrive ten times a second; gliding between them
          // for the same length of time makes the movement look continuous.
          transition: `transform ${POINTER_EVERY_MS}ms linear`,
        }}
      >
        {/* An arrow whose tip is the exact position. */}
        <svg width="16" height="16" viewBox="0 0 16 16" className="block">
          <path
            d="M1 1l5.2 13 2-5.4 5.4-2z"
            fill={person.color}
            stroke="var(--color-app)"
            strokeWidth="1"
            strokeLinejoin="round"
          />
        </svg>
        <span
          className="absolute top-3.5 left-3 rounded-sm px-1 text-note whitespace-nowrap text-select-ink"
          style={{ backgroundColor: person.color }}
        >
          {person.name}
        </span>
      </div>
    </>
  )
}
