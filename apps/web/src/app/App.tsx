import { Canvas } from '../editor/canvas/Canvas.tsx'
import { CommentsPanel } from '../editor/comments/CommentsPanel.tsx'
import { ContextMenu } from '../editor/menus/ContextMenu.tsx'
import { ExplorerPanel } from '../editor/panels/ExplorerPanel.tsx'
import { PropertiesPanel } from '../editor/panels/PropertiesPanel.tsx'
import { ShareBanner } from '../editor/ShareBanner.tsx'
import { StatusBar } from '../editor/StatusBar.tsx'
import { Timeline } from '../editor/timeline/Timeline.tsx'
import { TopBar } from '../editor/topbar/TopBar.tsx'
import { PanelDropPreview } from '../editor/panels/PanelDropPreview.tsx'
import { PanelResizer } from '../editor/panels/PanelResizer.tsx'
import { lazy, Suspense, useState } from 'react'
import { ReplaceWarning } from '../editor/panels/ReplaceWarning.tsx'
import { SmallScreenNotice } from '../editor/SmallScreenNotice.tsx'
import { useLostReferenceNotice } from '../editor/useLostReferenceNotice.ts'
import { useWindowSize } from '../editor/useWindowSize.ts'
import { tooSmallForEditor } from '../editor/smallScreen.ts'
import {
  canvasColumn,
  gridColumns,
  gridRows,
  type PanelLayout,
} from '../store/panelLayout.ts'
import { useViewStore } from '../store/viewStore.ts'
import { useKeyboardShortcuts } from './useKeyboardShortcuts.ts'

// The Logic side, loaded the first time you open it: it brings React Flow,
// which the Design side doesn't need, so the editor opens faster.
const LogicEditor = lazy(() => import('../editor/logic/LogicEditor.tsx'))

// The editor fills the window exactly (h-svh), so the page itself never
// scrolls. overflow-clip (not hidden) means it can't be scrolled at all,
// not even by the browser following a text selection off the edge.
// Rows: top bar, the shared-link strip (usually empty), the workspace,
// the status bar.
// The panels dock on either side of the canvas, or both on one side,
// stacked (store/panelLayout.ts). Explorer starts left, Properties right.
// Objects are inserted by right-clicking (or the Explorer's + buttons).
function App() {
  const panels = useViewStore((state) => state.panels)
  // Too small a window (a phone, say) gets a notice instead of a broken
  // layout, unless you chose "Continue anyway" (until the next reload).
  const windowSize = useWindowSize()
  const [continued, setContinued] = useState(false)
  const covered = tooSmallForEditor(windowSize) && !continued
  useKeyboardShortcuts(!covered)
  useLostReferenceNotice()

  return (
    <>
      {covered && (
        <SmallScreenNotice
          size={windowSize}
          onContinue={() => setContinued(true)}
        />
      )}
      <Editor panels={panels} covered={covered} />
    </>
  )
}

// The editor itself. While the small-screen notice covers it, it's inert:
// it can't be clicked, focused with Tab, or read by a screen reader, so
// nothing reaches it through the notice (but it stays loaded, as it was).
function Editor({
  panels,
  covered,
}: {
  panels: PanelLayout
  covered: boolean
}) {
  const mode = useViewStore((state) => state.mode)
  const timelineOpen = useViewStore((state) => state.timeline.open)
  return (
    <div
      inert={covered}
      // select-none: the editor's own labels and panels never get
      // highlighted by a stray drag (a right-click drag, say), like other
      // design tools. Text boxes still select as normal, and the code
      // preview opts back in so code can be copied.
      className="grid h-svh grid-rows-[auto_auto_1fr_auto] overflow-clip bg-app text-ink select-none"
    >
      <TopBar />
      {/* A shared link's "View only" strip (empty otherwise). */}
      <ShareBanner />
      {/* The workspace: a grid of [left side] canvas [right side], with two
          rows so panels docked on one side can stack (panelLayout.ts).
          Each panel places itself in it, so they're always the same three
          children here and moving a panel never rebuilds it: the Explorer
          keeps its open folders and filter. The id lets a panel drag
          measure the workspace. */}
      <div
        id="workspace"
        className="relative grid min-h-0"
        style={{
          gridTemplateColumns: gridColumns(panels),
          gridTemplateRows: gridRows(panels),
        }}
      >
        <ExplorerPanel />
        <div
          className="relative grid min-h-0 min-w-0"
          style={{ gridColumn: canvasColumn(panels), gridRow: '1 / 3' }}
        >
          {/* Design: the UI's canvas. Logic: its graph (Explorer and
              Properties stay, for the elements the graph works on). */}
          {mode === 'design' ? (
            // The canvas, with the animation timeline under it when open.
            <div className="flex min-h-0 min-w-0 flex-col">
              <div className="grid min-h-0 flex-1">
                <Canvas />
              </div>
              {timelineOpen && <Timeline />}
            </div>
          ) : (
            <Suspense fallback={<div className="bg-app" />}>
              <LogicEditor />
            </Suspense>
          )}
          {/* Floats over the right edge of the canvas while open. */}
          <CommentsPanel />
        </div>
        <PropertiesPanel />
        {/* Each side's resize edge, the full height of the workspace. */}
        {panels.left.length > 0 && <PanelResizer side="left" />}
        {panels.right.length > 0 && <PanelResizer side="right" />}
        <PanelDropPreview />
      </div>
      <StatusBar />
      {/* The right-click menu, drawn above everything when it's open. */}
      <ContextMenu />
      {/* "Replace this design?", before another design takes its place. */}
      <ReplaceWarning />
    </div>
  )
}

export default App
