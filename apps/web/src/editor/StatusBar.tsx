import { useShallow } from 'zustand/react/shallow'
import { posedDocument } from '../model/animations.ts'
import { visualBox } from '../model/layout.ts'
import { useDocumentStore } from '../store/documentStore.ts'
import { currentView, screenOf, useViewStore } from '../store/viewStore.ts'

// What autosave is doing, in a few words. 'off' means the browser blocks
// storage, so nothing is being kept: saying "Saved" then would be a lie.
const SAVE_NOTES = {
  saved: { text: 'Saved locally', warn: false },
  saving: { text: 'Saving…', warn: false },
  failed: { text: 'Couldn’t save: storage full', warn: true },
  off: { text: 'Not saved: storage blocked', warn: true },
}

// The bar along the bottom. Left: what's selected, its size and position
// in pixels. Right: snapping (click to toggle), zoom (click to fit), and
// whether your work is saved.
export function StatusBar() {
  const screen = useViewStore(screenOf)
  const snapping = useViewStore((state) => state.snapping)
  const zoom = useViewStore(useShallow((state) => currentView(state).zoom))
  const status = useViewStore((state) => state.saveStatus)
  const notice = useViewStore((state) => state.notice)
  const design = useViewStore((state) => state.mode === 'design')
  const timelineOpen = useViewStore((state) => state.timeline.open)
  const { setSnapping, fit } = useViewStore.getState()
  const note = SAVE_NOTES[status]

  // Measured as shown: at the timeline's playhead while it's open.
  const pose = useViewStore((state) => state.animationPreview?.pose)
  const selected = useDocumentStore(
    useShallow((state) => {
      const { selection } = state
      const document = pose
        ? posedDocument(state.document, pose)
        : state.document
      if (selection.length > 1) return { many: selection.length }
      const id = selection[0] ?? document.rootId
      const node = document.nodes[id]
      if (!node) return null
      const box = visualBox(document, id, screen) // UIScale included
      return {
        name: node.name,
        className: node.className,
        width: Math.round(box.width),
        height: Math.round(box.height),
        x: Math.round(box.x),
        y: Math.round(box.y),
      }
    }),
  )

  return (
    <footer className="flex h-7 items-center justify-between gap-4 border-t border-line bg-panel px-3 font-mono text-note text-muted">
      <p className="flex min-w-0 items-center gap-3 truncate">
        {selected && 'many' in selected ? (
          <span>{selected.many} selected</span>
        ) : selected ? (
          <>
            <span className="truncate text-ink">
              {selected.name} · {selected.className}
            </span>
            <Divider />
            <span>
              {selected.width} × {selected.height} px
            </span>
            <Divider />
            <span>
              x {selected.x} y {selected.y}
            </span>
          </>
        ) : null}
      </p>
      <div className="flex min-w-0 items-center gap-3">
        {/* A passing message (useViewStore's showNotice), in the warning yellow. */}
        {notice && (
          <>
            <span role="status" className="truncate text-warn">
              {notice}
            </span>
            <Divider />
          </>
        )}
        {/* Snapping and zoom belong to the Design canvas (the graph
            has its own zoom buttons). */}
        {design && (
          <>
            <button
              type="button"
              aria-pressed={timelineOpen}
              onClick={() =>
                useViewStore.getState().setTimeline({ open: !timelineOpen })
              }
              title="Show or hide the animation timeline"
              className={timelineOpen ? 'text-ink' : 'hover:text-ink'}
            >
              Timeline
            </button>
            <Divider />
            <button
              type="button"
              onClick={() => setSnapping(!snapping)}
              title="Snap to the parent and siblings while dragging (hold ⌘ to skip once)"
              className="hover:text-ink"
            >
              Snap {snapping ? 'on' : 'off'}
            </button>
            <Divider />
            <button
              type="button"
              onClick={fit}
              title="Zoom to fit (⌘0)"
              className="tabular-nums hover:text-ink"
            >
              {Math.round(zoom * 100)}%
            </button>
            <Divider />
          </>
        )}
        <span className={note.warn ? 'text-warn' : undefined}>{note.text}</span>
      </div>
    </footer>
  )
}

function Divider() {
  return <span className="h-3 w-px bg-line" />
}
