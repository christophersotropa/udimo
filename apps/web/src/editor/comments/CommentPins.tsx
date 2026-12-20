import { useShallow } from 'zustand/react/shallow'
import { openCountByNode } from '../../cloud/comments.ts'
import { resolveProps } from '../../model/defaults.ts'
import { visualBox } from '../../model/layout.ts'
import { setCommentsOpen, useComments } from '../../store/comments.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { screenOf, useViewStore } from '../../store/viewStore.ts'
import { CommentIcon } from '../panels/icons.tsx'

// A pin on each element with open comments: a small bubble with how many,
// inside the element's top-right corner (inside, so the edge of the game
// screen never cuts it off). Clicking one selects the element and opens
// the Comments panel. Goes in CanvasOverlay, so it's drawn in game pixels
// and scaled back to one size on screen.
export function CommentPins() {
  const threads = useComments((state) => state.threads)
  const screen = useViewStore(screenOf)
  const counts = openCountByNode(threads)
  // Each pin as "id,x,y,count", so an edit elsewhere doesn't redraw them.
  const pins = useDocumentStore(
    useShallow((state) =>
      Object.entries(counts).flatMap(([id, count]) => {
        const node = state.document.nodes[id]
        if (!node || !resolveProps(node).Visible) return []
        const box = visualBox(state.document, id, screen)
        return [`${id},${box.x + box.width},${box.y},${count}`]
      }),
    ),
  )
  const select = useDocumentStore((state) => state.select)

  return pins.map((text) => {
    const [id, x, y, count] = text.split(',')
    return (
      // A zero-size point at the element's top-right corner, scaled by
      // 1 / zoom so the pin stays the same size on screen. The pin hangs
      // left and down from it, 2 screen pixels in.
      <div
        key={id}
        className="absolute size-0"
        style={{
          left: Number(x),
          top: Number(y),
          transformOrigin: 'top left',
          transform: 'scale(calc(1 / var(--canvas-scale)))',
        }}
      >
        <button
          type="button"
          aria-label={`${count} comment${count === '1' ? '' : 's'}`}
          title="Comments"
          // Pressing a pin mustn't reach the canvas, which would start a
          // drag or clear the selection.
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => {
            select(id)
            setCommentsOpen(true)
          }}
          className="pointer-events-auto absolute top-0.5 right-0.5 flex h-5 items-center gap-0.5 rounded-full bg-accent-fill px-1.5 text-note font-semibold text-accent-ink shadow-md shadow-black/40 hover:bg-accent-fill-hover"
        >
          <CommentIcon size={11} />
          {count}
        </button>
      </div>
    )
  })
}
