import { create } from 'zustand'
import { fitView, type Point, type View, zoomAt } from '../lib/viewport.ts'
import { DEVICES, type DeviceId, type ScreenSize } from '../model/screen.ts'
import type { GraphNodeId } from '../model/graph.ts'
import type { Guide } from '../model/snap.ts'
import type { LookName } from '../model/states.ts'
import type { ModifierClass, NodeId, Props } from '../model/types.ts'
import type { ImportSummary } from '../import/summary.ts'
import type { SaveStatus } from './autosave.ts'
import {
  clampPanelWidth,
  clampSplit,
  DEFAULT_PANEL_LAYOUT,
  type DropSpot,
  mirrored,
  movePanel,
  type PanelId,
  type PanelLayout,
  type Rect,
  type Side,
} from './panelLayout.ts'

// A panel being dragged by its title bar: where it would dock if let go
// (null: where it already is), and that spot's rectangle in the workspace,
// for drawing it.
export type PanelDrag = {
  id: PanelId
  spot: DropSpot | null
  preview: Rect | null
}

// What a left-drag on the canvas does: select and move, or pan the view.
export type Tool = 'select' | 'hand'

// What the middle of the editor shows: the UI's canvas (Design) or its
// logic graph (Logic). The top bar switches between them.
export type EditorMode = 'design' | 'logic'

// An open right-click menu: where it is on the page, and the element it's
// about (the ScreenGui for empty canvas). `insertOnly` opens just the
// Insert Object list (from a "+" button).
export type ContextMenuState = {
  x: number
  y: number
  targetId: NodeId
  insertOnly?: boolean
  // Opened on a modifier's line in the Explorer: the menu is about that
  // modifier (Edit, Delete), not about the element it's on.
  modifier?: ModifierClass
}

// A request to show a modifier's fields in Properties: from a click on its
// line in the Explorer, or "Edit UICorner" in its menu. A new object each
// time, so asking twice for the same one still counts as a new request.
export type ModifierReveal = { id: NodeId; modifier: ModifierClass }

// A request to show a logic graph node: the Logic side selects it and
// pans to it. A new object each time, like ModifierReveal.
export type GraphReveal = { id: GraphNodeId }

// Editor view state: which device screen is shown, and how it's zoomed and
// panned. Like the selection it's not part of the document, so it's never
// undone, saved or exported. It's a separate store, so zooming doesn't
// touch the document store at all.

export type ViewState = {
  mode: EditorMode
  device: DeviceId
  // The canvas area's size, kept up to date by the Canvas.
  area: ScreenSize
  // A view you chose by zooming or panning, or null for "fit to the area".
  custom: View | null
  // Alignment guides to draw while a drag is snapping, in game pixels from
  // the screen's top-left corner. Empty when nothing is snapping.
  guides: Guide[]
  // Snap to the parent and siblings while dragging (the status bar toggle).
  snapping: boolean
  // The code preview beside the logic graph is showing (LogicEditor). It
  // starts closed each time you switch to Logic, so the graph gets the
  // room first.
  codePreview: boolean
  // Its width in pixels (dragging its left edge changes it).
  codePreviewWidth: number
  // The export dialog is open (from the Export button, File menu or ⌘E).
  exportOpen: boolean
  // The text element whose text is being edited on the canvas, else null.
  editingTextId: NodeId | null
  // Properties sections you've folded shut, by title ("Appearance"), so
  // they stay shut as you click from element to element.
  closedSections: string[]
  tool: Tool
  // Autosave's status, or 'off' when the browser blocks storage.
  saveStatus: SaveStatus | 'off'
  contextMenu: ContextMenuState | null
  // An element whose name should switch to a rename box in the Explorer
  // (asked for by F2 or the menu), else null.
  renamingId: NodeId | null
  // Which panels are docked on which side, and the sizes (panelLayout.ts).
  panels: PanelLayout
  panelDrag: PanelDrag | null
  // A short message in the status bar (say, why a dropped file couldn't
  // be used), or null. It clears itself after a few seconds.
  notice: string | null
  // The latest "show this modifier's fields" request (ModifiersSection
  // opens and scrolls to it), or null.
  modifierReveal: ModifierReveal | null
  // The latest "show this graph node" request (LogicEditor), or null.
  graphReveal: GraphReveal | null
  // An element shown in its hover or pressed look on the canvas (picked in
  // Properties' Hover and press section), or null for none. Only while
  // that element is the one selected (see useShownNode).
  statePreview: { id: NodeId; look: LookName } | null
  // The animation timeline under the Design canvas (editor/timeline):
  // whether it's open, its height in pixels, the animation it shows (null:
  // the first), where its playhead is (seconds), and the keyframe
  // selected on it (by track and keyframe id), if any.
  timeline: {
    open: boolean
    height: number
    animation: string | null
    time: number
    keyframe: { track: string; key: string } | null
  }
  // While the timeline is open: what its animation does to the canvas at
  // the playhead (each animated element's properties, by id, from
  // animationPose in model/animations.ts) and which animation that is.
  // null when nothing is previewed.
  animationPreview: {
    name: string
    time: number
    pose: Record<NodeId, Partial<Props>>
  } | null
  // What the last .rbxmx import did, shown in the Import dialog, or why it
  // failed (error); null when the dialog is closed.
  importReport: (ImportSummary & { error?: string }) | null

  setMode: (mode: EditorMode) => void
  setDevice: (device: DeviceId) => void
  setArea: (area: ScreenSize) => void
  fit: () => void
  // Zooms by a factor (2 = twice as big) around a point of the canvas area;
  // its center if no point is given.
  zoomBy: (factor: number, point?: Point) => void
  zoomTo: (zoom: number) => void
  panBy: (dx: number, dy: number) => void
  setGuides: (guides: Guide[]) => void
  setTool: (tool: Tool) => void
  setSnapping: (on: boolean) => void
  setExportOpen: (open: boolean) => void
  toggleSection: (title: string) => void
  setEditingTextId: (id: NodeId | null) => void
  setSaveStatus: (status: SaveStatus | 'off') => void
  openContextMenu: (menu: ContextMenuState) => void
  closeContextMenu: () => void
  setRenamingId: (id: NodeId | null) => void
  setSideWidth: (side: Side, width: number) => void
  setPanelSplit: (split: number) => void
  dockPanel: (id: PanelId, spot: DropSpot) => void
  // Flips the panels left to right.
  swapPanels: () => void
  // Back to the starting layout: Explorer left, Properties right.
  resetPanels: () => void
  setPanelDrag: (drag: PanelDrag | null) => void
  showNotice: (text: string) => void
  // Asks Properties to open a modifier's fields, unfolding the Modifiers
  // section first if you had folded it shut.
  revealModifier: (id: NodeId, modifier: ModifierClass) => void
  // Switches to the Logic side and asks it to show a graph node (from an
  // export warning, say).
  revealGraphNode: (id: GraphNodeId) => void
  setCodePreview: (open: boolean) => void
  setStatePreview: (preview: ViewState['statePreview']) => void
  // Changes some of the timeline's state. Its height is kept between
  // TIMELINE_HEIGHT's min and max, its time at 0 or more, and picking
  // another animation lets go of the selected keyframe.
  setTimeline: (changes: Partial<ViewState['timeline']>) => void
  setAnimationPreview: (preview: ViewState['animationPreview']) => void
  // Kept between CODE_PREVIEW_WIDTH's min and max.
  setCodePreviewWidth: (width: number) => void
  setImportReport: (report: ViewState['importReport']) => void
}

// The screen size for a device.
export function screenOf(state: Pick<ViewState, 'device'>): ScreenSize {
  return DEVICES[state.device]
}

// The view to draw right now: the one you chose, or the fitted one.
export function currentView(
  state: Pick<ViewState, 'device' | 'area' | 'custom'>,
): View {
  return state.custom ?? fitView(state.area, screenOf(state))
}

// The code preview's width: where it starts, and how narrow or wide a
// drag can make it.
export const CODE_PREVIEW_WIDTH = { default: 360, min: 260, max: 720 }

// The timeline's height: where it starts, and how short or tall a drag can
// make it.
export const TIMELINE_HEIGHT = { default: 240, min: 150, max: 600 }

// How long a status bar notice stays, in ms.
const NOTICE_MS = 5000
let noticeTimer: ReturnType<typeof setTimeout> | undefined

export function createViewStore() {
  return create<ViewState>()((set, get) => {
    // Switching to Logic (from Design) closes the code preview.
    const closedPreview = (mode: EditorMode) =>
      mode === 'logic' && get().mode !== 'logic' ? { codePreview: false } : {}
    return {
      mode: 'design',
      device: 'pc',
      area: { width: 0, height: 0 },
      custom: null,
      guides: [],
      snapping: true,
      codePreview: false,
      codePreviewWidth: CODE_PREVIEW_WIDTH.default,
      exportOpen: false,
      closedSections: [],
      editingTextId: null,
      tool: 'select',
      saveStatus: 'saved',
      contextMenu: null,
      renamingId: null,
      panels: DEFAULT_PANEL_LAYOUT,
      panelDrag: null,
      notice: null,
      modifierReveal: null,
      graphReveal: null,
      statePreview: null,
      timeline: {
        open: false,
        height: TIMELINE_HEIGHT.default,
        animation: null,
        time: 0,
        keyframe: null,
      },
      animationPreview: null,
      importReport: null,

      // Switching closes the right-click menu, which belongs to the other side.
      setMode: (mode) =>
        set({ mode, contextMenu: null, ...closedPreview(mode) }),
      // A new device starts fitted, since the old zoom may not suit it.
      setDevice: (device) => set({ device, custom: null }),
      setArea: (area) => set({ area }),
      fit: () => set({ custom: null }),

      zoomBy: (factor, point) => {
        const state = get()
        const view = currentView(state)
        const at = point ?? {
          x: state.area.width / 2,
          y: state.area.height / 2,
        }
        set({ custom: zoomAt(view, at, view.zoom * factor) })
      },

      zoomTo: (zoom) => {
        const state = get()
        const center = { x: state.area.width / 2, y: state.area.height / 2 }
        set({ custom: zoomAt(currentView(state), center, zoom) })
      },

      panBy: (dx, dy) => {
        const view = currentView(get())
        set({ custom: { ...view, x: view.x + dx, y: view.y + dy } })
      },

      setTool: (tool) => set({ tool }),
      setSnapping: (snapping) => set({ snapping }),
      setCodePreview: (codePreview) => set({ codePreview }),
      setStatePreview: (statePreview) => set({ statePreview }),
      setAnimationPreview: (animationPreview) => set({ animationPreview }),
      setTimeline: (changes) => {
        const timeline = { ...get().timeline, ...changes }
        timeline.height = Math.round(
          Math.min(
            TIMELINE_HEIGHT.max,
            Math.max(TIMELINE_HEIGHT.min, timeline.height),
          ),
        )
        timeline.time = Math.max(0, timeline.time)
        if (
          changes.animation !== undefined &&
          changes.animation !== get().timeline.animation
        ) {
          timeline.keyframe = changes.keyframe ?? null
        }
        set({ timeline })
      },
      setCodePreviewWidth: (width) =>
        set({
          codePreviewWidth: Math.round(
            Math.min(
              CODE_PREVIEW_WIDTH.max,
              Math.max(CODE_PREVIEW_WIDTH.min, width),
            ),
          ),
        }),
      setExportOpen: (exportOpen) => set({ exportOpen }),
      setEditingTextId: (editingTextId) => set({ editingTextId }),
      toggleSection: (title) =>
        set({
          closedSections: get().closedSections.includes(title)
            ? get().closedSections.filter((t) => t !== title)
            : [...get().closedSections, title],
        }),
      setSaveStatus: (saveStatus) => set({ saveStatus }),
      openContextMenu: (contextMenu) => set({ contextMenu }),
      closeContextMenu: () => set({ contextMenu: null }),
      setRenamingId: (renamingId) => set({ renamingId }),

      setSideWidth: (side, width) => {
        const panels = get().panels
        const clamped = clampPanelWidth(width)
        if (panels.widths[side] === clamped) return // nothing to redraw
        set({
          panels: { ...panels, widths: { ...panels.widths, [side]: clamped } },
        })
      },
      setPanelSplit: (split) =>
        set({ panels: { ...get().panels, split: clampSplit(split) } }),
      dockPanel: (id, spot) =>
        set({ panels: movePanel(get().panels, id, spot) }),
      swapPanels: () => set({ panels: mirrored(get().panels) }),
      resetPanels: () => set({ panels: DEFAULT_PANEL_LAYOUT }),
      setPanelDrag: (panelDrag) => set({ panelDrag }),
      showNotice: (text) => {
        set({ notice: text })
        clearTimeout(noticeTimer)
        noticeTimer = setTimeout(() => set({ notice: null }), NOTICE_MS)
      },

      revealModifier: (id, modifier) =>
        set({
          modifierReveal: { id, modifier },
          // The section title Section folds by (ModifiersSection).
          closedSections: get().closedSections.filter((t) => t !== 'Modifiers'),
        }),

      revealGraphNode: (id) =>
        set({
          mode: 'logic',
          contextMenu: null,
          graphReveal: { id },
          ...closedPreview('logic'),
        }),

      setImportReport: (importReport) => set({ importReport }),

      setGuides: (guides) => {
        // Skip the update (and the redraw) when there were none and still are.
        if (guides.length === 0 && get().guides.length === 0) return
        set({ guides })
      },
    }
  })
}

// The one view store the editor uses.
export const useViewStore = createViewStore()
