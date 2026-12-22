import {
  Background,
  BackgroundVariant,
  type Connection,
  Controls,
  type Edge,
  type EdgeChangeset,
  type FinalConnectionState,
  type NodeChangeset,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useNodesInitialized,
  useReactFlow,
  useViewport,
  type Viewport,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  canConnect,
  elementNeed,
  elementProblem,
  fromPinOf,
  GRAPH_NODE_KINDS,
  type GraphNode,
  type GraphNodeId,
  type GraphNodeKind,
  isFlowWire,
  kindFits,
  type LogicGraph,
  nodesInComment,
  pinsOf,
  settingsOf,
  settingsProblem,
  toPinOf,
  variableOf,
} from '../../model/graph.ts'
import type { NodeId, UiDocument } from '../../model/types.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { reportPointer } from '../../store/presence.ts'
import { RemoteGraphCursors } from '../canvas/RemotePointers.tsx'
import {
  ELEMENT_DROP_ATTRIBUTE,
  type ElementDrag,
  setElementDropHandler,
  useElementDrag,
} from '../../store/elementDrag.ts'
import { type GraphReveal, useViewStore } from '../../store/viewStore.ts'
import { ClassIcon } from '../panels/ClassIcon.tsx'
import { CodeIcon, PlusIcon } from '../panels/icons.tsx'
import { Button } from '../ui/Button.tsx'
import { AddNodeMenu } from './AddNodeMenu.tsx'
import { CodePreview } from './CodePreview.tsx'
import { ElementPicker } from './ElementPicker.tsx'
import { type GraphFlowNode, GraphNodeView } from './GraphNodeView.tsx'
import { type CommentFlowNode, CommentView } from './CommentView.tsx'
import { PickElementContext } from './pickElement.ts'
import {
  copyGraphItems,
  fragmentCorner,
  type GraphFragment,
} from '../../model/graphClipboard.ts'

type XY = { x: number; y: number }
import { VariablesMenu } from './VariablesMenu.tsx'

// The Logic side of the editor: the logic graph (model/graph.ts), drawn
// and edited with React Flow (@xyflow/react), a library for node editors
// that handles panning, zooming, dragging and drawing wires.
//
// The document store owns the graph, so undo, autosave and export all
// see it. React Flow gets a copy shaped its way (GraphFlowNode, Edge),
// plus a few things only it cares about: which graph nodes are selected
// and how big each one measured. Edits go back to the store.

const NODE_TYPES = { graph: GraphNodeView, comment: CommentView }
// What React Flow draws: graph nodes, and comment boxes behind them.
type FlowNode = GraphFlowNode | CommentFlowNode

// What Copy or Cut last took from the graph (see model/graphClipboard.ts).
// Kept while you switch sides, like the Design side's clipboard.
let clipboard: GraphFragment | null = null
// How far a duplicate (or a paste with the pointer away from the graph)
// lands from the originals, in graph pixels.
const PASTE_OFFSET = 40
// Room round the graph nodes a new comment box goes round.
const COMMENT_PADDING = 24
const EMPTY_GRAPH: LogicGraph = { nodes: {}, wires: [] }
// A graph node's size on the graph (GraphNodeView: w-52, two 32px rows),
// and its header's height (its flow pins sit halfway down it).
const NODE_SIZE = { width: 208, height: 64 }
const HEADER_HEIGHT = 32

// Where you'd panned and zoomed to, kept while you're on the Design side
// so coming back finds the graph as you left it. (null: fit it to view.)
let savedViewport: Viewport | null = null
// The last "show this graph node" request dealt with (see useViewStore's
// revealGraphNode), so one isn't dealt with again when the graph reopens.
let shownReveal: GraphReveal | null = null

export default function LogicEditor() {
  // useReactFlow (below) needs to be inside a ReactFlowProvider.
  return (
    <ReactFlowProvider>
      <LogicCanvas />
    </ReactFlowProvider>
  )
}

// The open "Add node" menu: where it is on the page, where the new node
// goes on the graph, the node to wire it after (a wire dragged into empty
// space) and the element it will use (one dropped from the Explorer), if
// any.
type MenuState = {
  x: number
  y: number
  at: { x: number; y: number }
  after: { id: GraphNodeId; pin: string } | null
  element: NodeId | null
}

// The other people's pointers over the graph (store/presence.ts). Inside
// <ReactFlow>, so it can read the graph's pan and zoom and is drawn over
// the nodes.
function GraphCursors() {
  const view = useViewport()
  // Leaving the Logic side: your pointer is no longer over the graph.
  useEffect(() => () => reportPointer(null, 'logic'), [])
  return <RemoteGraphCursors view={view} />
}

// The open element picker: which graph node it's for, and where it is.
type PickerState = { id: GraphNodeId; x: number; y: number }

function LogicCanvas() {
  const doc = useDocumentStore((state) => state.document)
  const graph = doc.logic ?? EMPTY_GRAPH
  const store = useDocumentStore.getState
  const { screenToFlowPosition, setCenter } = useReactFlow()
  const paneRef = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [picker, setPicker] = useState<PickerState | null>(null)

  // React Flow's copy of the graph nodes. Rebuilt whenever the document
  // changes (the graph, or an element a graph node uses), keeping what
  // only React Flow knows. (Adjusting state while rendering, as the
  // Explorer does for the selection: see "You Might Not Need an Effect"
  // in React's docs.)
  // Graph nodes and comments just pasted or made, which start selected.
  const [justAdded, setJustAdded] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const [nodes, setNodes] = useState(() => toFlowNodes(doc, [], justAdded))
  const [synced, setSynced] = useState(doc)
  if (synced !== doc) {
    setSynced(doc)
    setNodes((previous) => toFlowNodes(doc, previous, justAdded))
  }

  // Wires: only their selection is React Flow's.
  const [selectedWires, setSelectedWires] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  // A value wire is coloured by the type it carries (index.css).
  const edges = useMemo<Edge[]>(
    () =>
      graph.wires.map((wire) => {
        const source = graph.nodes[wire.from]
        const type =
          !isFlowWire(wire) && source ? pinsOf(graph, source).output : null
        return {
          id: wire.id,
          source: wire.from,
          sourceHandle: fromPinOf(wire),
          target: wire.to,
          targetHandle: toPinOf(wire),
          selected: selectedWires.has(wire.id),
          className: type ? `value-wire ${type}` : undefined,
        }
      }),
    [graph, selectedWires],
  )

  // Everything React Flow reports about nodes: moves go to the store (one
  // undo step per drag, see onNodeDragStart), the rest only to its copy.
  // Deleting is onDelete's job.
  // A comment box being dragged takes the graph nodes inside it along:
  // where each started, noted when the drag begins (see onDragStart).
  const carried = useRef(
    new Map<string, { from: XY; nodes: Map<GraphNodeId, XY> }>(),
  )
  const onNodesChange = useCallback(
    (changes: NodeChangeset<FlowNode>) => {
      const moves: Record<string, XY> = {}
      for (const change of changes) {
        if (change.type === 'position' && change.position) {
          moves[change.id] = change.position
          const box = carried.current.get(change.id)
          if (box) {
            const dx = change.position.x - box.from.x
            const dy = change.position.y - box.from.y
            for (const [id, at] of box.nodes) {
              moves[id] = { x: at.x + dx, y: at.y + dy }
            }
          }
        }
      }
      setNodes((previous) => changes.applyTo(previous))
      if (Object.keys(moves).length > 0) store().moveGraphNodes(moves)
    },
    [store],
  )

  const onEdgesChange = useCallback((changes: EdgeChangeset<Edge>) => {
    setSelectedWires((previous) => {
      const next = new Set(previous)
      for (const change of changes) {
        if (change.type !== 'select') continue
        if (change.selected) next.add(change.id)
        else next.delete(change.id)
      }
      return next
    })
  }, [])

  // Opens the Add node menu at a point on the page.
  const openMenu = useCallback(
    (
      x: number,
      y: number,
      after: MenuState['after'] = null,
      element: NodeId | null = null,
    ) => {
      setMenu({ x, y, at: screenToFlowPosition({ x, y }), after, element })
    },
    [screenToFlowPosition],
  )

  // A graph node's element row was clicked: open the picker below it.
  const pickElement = useCallback((id: GraphNodeId, anchor: DOMRect) => {
    setPicker({ id, x: anchor.left, y: anchor.bottom + 4 })
  }, [])

  // An element dragged in from the Explorer (store/elementDrag.ts). While
  // it's over the graph: what's under the pointer, and what a drop would
  // do, for the label beside the pointer and the node's outline.
  const drag = useElementDrag((state) => state.drag)
  const dropping = useMemo(() => drag && dropPreview(doc, drag), [doc, drag])
  // Let go: use it on the graph node under the pointer, or on empty graph
  // open the Add node menu with only the kinds that can use it. An effect
  // event: the handler is set once, but always sees the latest of
  // everything.
  const onElementDrop = useEffectEvent((drop: ElementDrag) => {
    const preview = dropPreview(store().document, drop)
    if (preview.node && preview.ok) {
      store().setGraphNodeElement(preview.node, drop.id)
    } else if (preview.node) {
      useViewStore.getState().showNotice(preview.label)
    } else if (preview.ok) {
      openMenu(drop.x, drop.y, null, drop.id)
    }
  })
  useEffect(() => setElementDropHandler((drop) => onElementDrop(drop)), [])

  // A request to show a graph node (an export warning's "Show"): select it
  // (while rendering, as above), then pan to it once the nodes have been
  // measured (React Flow can't place the view before that).
  const reveal = useViewStore((state) => state.graphReveal)
  const revealPending = reveal !== null && reveal !== shownReveal
  const [selectedFor, setSelectedFor] = useState<GraphReveal | null>(null)
  if (revealPending && selectedFor !== reveal) {
    setSelectedFor(reveal)
    setNodes((previous) =>
      previous.map((node) => ({ ...node, selected: node.id === reveal.id })),
    )
    setSelectedWires(new Set())
  }
  const initialized = useNodesInitialized()
  useEffect(() => {
    if (!revealPending || !initialized) return
    shownReveal = reveal
    const target = store().document.logic?.nodes[reveal.id]
    if (!target) return
    void setCenter(
      target.at.x + NODE_SIZE.width / 2,
      target.at.y + NODE_SIZE.height / 2,
      { zoom: 1, duration: 250 },
    )
  }, [reveal, revealPending, initialized, setCenter, store])

  // A flow wire let go of in empty space: offer the actions that could
  // follow, and wire the one you pick after where the wire started (a quick
  // way to build a chain without lining handles up). From a Branch's True
  // or False, it's wired after that way. (Not for value wires.)
  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, connection: FinalConnectionState) => {
      if (connection.isValid || !connection.fromNode) return
      if (connection.fromHandle?.type !== 'source' || connection.toNode) return
      const pin = connection.fromHandle.id ?? 'next'
      if (pin === 'value') return
      const point = 'changedTouches' in event ? event.changedTouches[0] : event
      openMenu(point.clientX, point.clientY, {
        id: connection.fromNode.id,
        pin,
      })
    },
    [openMenu],
  )

  // Adds the picked kind where the menu opened (wired after `after`, all
  // as one undo step), then closes the menu.
  function addNode(kind: GraphNodeKind) {
    if (!menu) return
    const { beginGroup, endGroup, addGraphNode, connectGraphNodes } = store()
    beginGroup()
    // Its "in" pin on the point (it's halfway down the header).
    const id = addGraphNode(
      kind,
      { x: menu.at.x, y: menu.at.y - HEADER_HEIGHT / 2 },
      menu.element,
    )
    if (menu.after) connectGraphNodes(menu.after.id, id, menu.after.pin)
    endGroup()
    setMenu(null)
  }

  // The menu from a button: it opens under the button, and the node goes
  // in the middle of the view.
  function openMenuFromButton(button: HTMLElement) {
    const pane = paneRef.current?.getBoundingClientRect()
    const box = button.getBoundingClientRect()
    if (!pane) return
    const middle = screenToFlowPosition({
      x: pane.left + pane.width / 2 - NODE_SIZE.width / 2,
      y: pane.top + pane.height / 2,
    })
    setMenu({
      x: box.left,
      y: box.bottom + 4,
      at: middle,
      after: null,
      element: null,
    })
  }

  // With an element from the Explorer: only the kinds that can use it.
  const menuElement = menu?.element ?? null
  const menuFits = useMemo(
    () =>
      menuElement === null
        ? undefined
        : (kind: GraphNodeKind) =>
            kindFits(store().document, kind, menuElement),
    [menuElement, store],
  )

  // The graph node a dragged element is over gets an outline: blue if it
  // can use it, red if not. (A class on React Flow's own node wrapper.)
  const shownNodes = useMemo(
    () =>
      dropping?.node
        ? nodes.map((node) =>
            node.id === dropping.node
              ? {
                  ...node,
                  className: dropping.ok
                    ? 'element-drop-ok'
                    : 'element-drop-no',
                }
              : node,
          )
        : nodes,
    [nodes, dropping],
  )

  // Starting a drag (one node or a selection): one undo step, and note the
  // graph nodes inside any comment box being dragged, so they come along.
  // (Ones being dragged anyway aren't carried twice.)
  function onDragStart(dragged: FlowNode[]) {
    store().beginGroup()
    carried.current.clear()
    const graphNow = store().document.logic ?? EMPTY_GRAPH
    const draggedIds = new Set(dragged.map((n) => n.id))
    for (const node of dragged) {
      const comment = graphNow.comments?.[node.id]
      if (!comment) continue
      const inside = nodesInComment(graphNow, comment).filter(
        (n) => !draggedIds.has(n.id),
      )
      carried.current.set(comment.id, {
        from: { ...comment.at },
        nodes: new Map(inside.map((n) => [n.id, { ...n.at }])),
      })
    }
  }
  function onDragStop() {
    carried.current.clear()
    store().endGroup()
  }

  // What's selected on the graph: graph nodes and comment boxes.
  const selectedItems = () =>
    nodes.filter((node) => node.selected).map((node) => node.id)

  // Selects these (pasted or new) and nothing else.
  function selectOnly(ids: string[]) {
    setNodes((previous) =>
      previous.map((node) =>
        node.selected ? { ...node, selected: false } : node,
      ),
    )
    setSelectedWires(new Set())
    setJustAdded(new Set(ids))
  }

  // Pastes a fragment so its top-left corner lands at `at` (one undo step).
  function paste(fragment: GraphFragment, at: XY) {
    const corner = fragmentCorner(fragment)
    selectOnly(
      store().addGraphFragment(fragment, {
        x: at.x - corner.x,
        y: at.y - corner.y,
      }),
    )
  }

  // The pointer's last place over the graph, so a paste lands there.
  const pointer = useRef<{ x: number; y: number } | null>(null)

  // A comment box round the selected graph nodes (with room for its
  // title), or a new one in the middle of the view if none is selected.
  function addComment() {
    const graphNow = store().document.logic ?? EMPTY_GRAPH
    const chosen = nodes.filter(
      (node) => node.selected && graphNow.nodes[node.id],
    )
    if (chosen.length > 0) {
      const left = Math.min(...chosen.map((n) => n.position.x))
      const top = Math.min(...chosen.map((n) => n.position.y))
      const right = Math.max(
        ...chosen.map(
          (n) => n.position.x + (n.measured?.width ?? NODE_SIZE.width),
        ),
      )
      const bottom = Math.max(
        ...chosen.map(
          (n) => n.position.y + (n.measured?.height ?? NODE_SIZE.height),
        ),
      )
      const id = store().addComment(
        { x: left - COMMENT_PADDING, y: top - COMMENT_PADDING - HEADER_HEIGHT },
        {
          width: right - left + COMMENT_PADDING * 2,
          height: bottom - top + COMMENT_PADDING * 2 + HEADER_HEIGHT,
        },
      )
      selectOnly([id])
      return
    }
    const pane = paneRef.current?.getBoundingClientRect()
    if (!pane) return
    const middle = screenToFlowPosition({
      x: pane.left + pane.width / 2,
      y: pane.top + pane.height / 2,
    })
    selectOnly([
      store().addComment(
        { x: middle.x - 180, y: middle.y - 110 },
        { width: 360, height: 220 },
      ),
    ])
  }

  // The graph's own shortcuts: ⌘C, ⌘X, ⌘V and ⌘D copy, cut, paste and
  // duplicate graph nodes and comment boxes; C puts a comment box round
  // the selection. (The editor's Design-side shortcuts are off here, see
  // useKeyboardShortcuts.) Not while typing, or in a menu or dialog.
  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (target.closest('input, textarea, select, [contenteditable="true"]')) {
      return
    }
    if (target.closest('[role="menu"], dialog')) return
    const command = event.metaKey || event.ctrlKey
    const key = event.key.toLowerCase()
    const graphNow = store().document.logic ?? EMPTY_GRAPH
    const notice = useViewStore.getState().showNotice
    if (command && (key === 'c' || key === 'x' || key === 'd')) {
      const ids = selectedItems()
      const fragment = copyGraphItems(graphNow, ids)
      if (!fragment) return
      event.preventDefault()
      if (key === 'd') {
        const corner = fragmentCorner(fragment)
        paste(fragment, {
          x: corner.x + PASTE_OFFSET,
          y: corner.y + PASTE_OFFSET,
        })
        return
      }
      clipboard = fragment
      if (key === 'x') store().deleteGraphItems(ids, [])
      const n = fragment.nodes.length + fragment.comments.length
      notice(`${key === 'x' ? 'Cut' : 'Copied'} ${n} item${n === 1 ? '' : 's'}`)
    } else if (command && key === 'v') {
      if (!clipboard) return
      event.preventDefault()
      // Where the pointer is, if it's over the graph; else beside where
      // the copies came from.
      const pane = paneRef.current?.getBoundingClientRect()
      const p = pointer.current
      const over =
        pane && p
          ? p.x >= pane.left &&
            p.x <= pane.right &&
            p.y >= pane.top &&
            p.y <= pane.bottom
          : false
      const corner = fragmentCorner(clipboard)
      paste(
        clipboard,
        over && p
          ? screenToFlowPosition(p)
          : { x: corner.x + PASTE_OFFSET, y: corner.y + PASTE_OFFSET },
      )
    } else if (!command && !event.altKey && key === 'c') {
      event.preventDefault()
      addComment()
    }
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onShortcut(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  const isEmpty = nodes.length === 0
  const pickerNode = picker ? graph.nodes[picker.id] : undefined

  // The selected graph nodes, for the code preview. Worked out from a
  // string of their ids, so it's a new array only when the selection
  // really changes (not on every frame of a drag).
  const codePreview = useViewStore((state) => state.codePreview)
  const selectedKey = nodes
    .filter((node) => node.selected && node.type === 'graph')
    .map((node) => node.id)
    .join(' ')
  const selectedIds = useMemo(
    () => (selectedKey ? selectedKey.split(' ') : []),
    [selectedKey],
  )

  return (
    // The graph, and the code preview beside it (if it's showing).
    <div className="grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)_auto]">
      <div
        ref={paneRef}
        className="logic-graph relative min-h-0 min-w-0"
        {...{ [ELEMENT_DROP_ATTRIBUTE]: '' }}
        onPointerMove={(event) => {
          pointer.current = { x: event.clientX, y: event.clientY }
          // For the other people in the project: where you're pointing,
          // in the graph's own coordinates (the same for everyone,
          // however each has panned and zoomed).
          reportPointer(
            screenToFlowPosition({ x: event.clientX, y: event.clientY }),
            'logic',
          )
        }}
        onPointerLeave={() => reportPointer(null, 'logic')}
      >
        <PickElementContext value={pickElement}>
          <ReactFlow<FlowNode, Edge>
            nodes={shownNodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onDelete={({ nodes: gone, edges: cut }) =>
              store().deleteGraphItems(
                gone.map((node) => node.id),
                cut.map((edge) => edge.id),
              )
            }
            isValidConnection={(c) =>
              canConnect(store().document.logic ?? EMPTY_GRAPH, {
                from: c.source,
                fromPin: c.sourceHandle ?? 'next',
                to: c.target,
                toPin: c.targetHandle ?? 'in',
              })
            }
            onConnect={(c: Connection) =>
              store().connectGraphNodes(
                c.source,
                c.target,
                c.sourceHandle ?? 'next',
                c.targetHandle ?? 'in',
              )
            }
            onConnectEnd={onConnectEnd}
            // A drag is many small moves: make it one undo step.
            onNodeDragStart={(_, __, dragged) => onDragStart(dragged)}
            onNodeDragStop={onDragStop}
            onSelectionDragStart={(_, dragged) => onDragStart(dragged)}
            onSelectionDragStop={onDragStop}
            // Selecting a comment box mustn't lift it over the graph nodes
            // in it.
            elevateNodesOnSelect={false}
            onPaneContextMenu={(event) => {
              event.preventDefault()
              openMenu(event.clientX, event.clientY)
            }}
            onNodeContextMenu={(event) => event.preventDefault()}
            onEdgeContextMenu={(event) => event.preventDefault()}
            // Like the Design canvas: drag across empty space to select (a node
            // the box touches counts), scroll or hold Space to pan, pinch or
            // ⌘-scroll to zoom. Delete or Backspace removes the selection.
            selectionOnDrag
            selectionMode={SelectionMode.Partial}
            // Shift-click (or ⌘-click) adds to the selection, as on the
            // Design canvas. (Box select is a drag across empty space, so
            // Shift needn't mean that here.)
            multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
            selectionKeyCode={null}
            panOnDrag={[1]}
            panOnScroll
            zoomOnDoubleClick={false}
            deleteKeyCode={['Backspace', 'Delete']}
            forceColorMode="dark"
            minZoom={0.25}
            maxZoom={2}
            defaultViewport={savedViewport ?? undefined}
            // Fit everything in view the first time, unless it opened to show
            // one graph node (the reveal above places the view).
            fitView={savedViewport === null && !revealPending}
            // padding in pixels (React Flow 13 reads a plain number as px).
            fitViewOptions={{ maxZoom: 1, padding: 48 }}
            onMoveEnd={(_, viewport) => {
              savedViewport = viewport
            }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} />
            <Controls showInteractive={false} position="bottom-left" />
            <Panel position="top-left" className="flex gap-1.5">
              <Button
                icon={<PlusIcon size={14} />}
                onClick={(event) => openMenuFromButton(event.currentTarget)}
              >
                Add node
              </Button>
              <VariablesMenu />
              <Button
                title="A box round the selected nodes, to group them (C)"
                onClick={addComment}
              >
                Comment
              </Button>
            </Panel>
            <GraphCursors />
            {!codePreview && (
              <Panel position="top-right">
                <Button
                  icon={<CodeIcon />}
                  onClick={() => useViewStore.getState().setCodePreview(true)}
                >
                  Show code
                </Button>
              </Panel>
            )}
            {!isEmpty && (
              <Panel
                position="bottom-center"
                className="max-w-[calc(100%-8rem)] text-center text-note text-balance text-muted select-none"
              >
                Right-click to add · drag from a dot to wire · drag elements in
                from the Explorer · ⌘C ⌘V ⌘D copy, paste, duplicate · C comment
                · ⌫ to delete
              </Panel>
            )}
          </ReactFlow>
        </PickElementContext>

        {/* With nothing yet, say what the graph is for and how to start. */}
        {isEmpty && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="max-w-sm text-center">
              <p className="text-title text-ink">Make your UI do things</p>
              <p className="mt-1.5 text-body text-muted">
                Start with an event, like{' '}
                <span className="text-ink">When pressed</span>, then wire what
                should happen after it. Right-click anywhere to add one, or drag
                an element in from the Explorer. It exports as a LocalScript.
              </p>
            </div>
          </div>
        )}

        {menu && (
          <AddNodeMenu
            x={menu.x}
            y={menu.y}
            actionsOnly={menu.after !== null}
            fits={menuFits}
            note={
              menu.element && doc.nodes[menu.element]
                ? `Uses ${doc.nodes[menu.element].name}`
                : undefined
            }
            onPick={addNode}
            onClose={() => setMenu(null)}
          />
        )}

        {picker && pickerNode && (
          <ElementPicker
            x={picker.x}
            y={picker.y}
            graphNode={pickerNode}
            onPick={(element) => {
              store().setGraphNodeElement(picker.id, element)
              setPicker(null)
            }}
            onClose={() => setPicker(null)}
          />
        )}

        {/* Beside the pointer while an element is dragged in: what it is,
          and what letting go would do. */}
        {drag && dropping && doc.nodes[drag.id] && (
          <div
            className="pointer-events-none fixed z-50 flex max-w-64 flex-col rounded-md bg-raised px-2.5 py-1.5 shadow-[0_8px_24px_rgb(0_0_0/0.5)] ring-1 ring-line"
            style={{ left: drag.x + 14, top: drag.y + 12 }}
          >
            <span className="flex items-center gap-2 text-body text-ink">
              <ClassIcon className={doc.nodes[drag.id].className} />
              <span className="truncate">{doc.nodes[drag.id].name}</span>
            </span>
            <span
              className={`text-note ${dropping.ok ? 'text-muted' : 'text-warn'}`}
            >
              {dropping.label}
            </span>
          </div>
        )}
      </div>
      {codePreview && <CodePreview selected={selectedIds} />}
    </div>
  )
}

// What dropping an element at a point on the page would do: use it on the
// graph node there (`node`), or, on empty graph, add a node with it.
// `ok`: it would work. `label`: says what happens, or why it can't.
function dropPreview(
  doc: UiDocument,
  drag: ElementDrag,
): { node: GraphNodeId | null; ok: boolean; label: string } {
  const hit = document.elementFromPoint(drag.x, drag.y)
  const nodeId =
    hit?.closest<HTMLElement>('.react-flow__node')?.dataset.id ?? null
  const graphNode = nodeId ? doc.logic?.nodes[nodeId] : undefined
  if (graphNode) {
    const { title } = GRAPH_NODE_KINDS[graphNode.kind]
    if (kindFits(doc, graphNode.kind, drag.id)) {
      return { node: graphNode.id, ok: true, label: `Use on “${title}”` }
    }
    const label =
      GRAPH_NODE_KINDS[graphNode.kind].elements === 'none'
        ? `“${title}” doesn’t use an element`
        : `“${title}” needs ${elementNeed(graphNode.kind).replace(/ \(.*\)$/, '')}`
    return { node: graphNode.id, ok: false, label }
  }
  const fitsSome = (Object.keys(GRAPH_NODE_KINDS) as GraphNodeKind[]).some(
    (kind) => kindFits(doc, kind, drag.id),
  )
  return fitsSome
    ? { node: null, ok: true, label: 'Drop to add a node that uses it' }
    : { node: null, ok: false, label: 'The ScreenGui can’t be used here' }
}

// The store's graph nodes and comment boxes as React Flow nodes. Each
// keeps what React Flow had found out about it (selected, measured size,
// mid-drag), and its old `data` when nothing in it changed, so the views'
// memo can skip it. Something new starts selected if it's in `justAdded`
// (a paste, a new comment box).
function toFlowNodes(
  doc: UiDocument,
  previous: FlowNode[],
  justAdded: ReadonlySet<string>,
): FlowNode[] {
  const before = new Map(previous.map((node) => [node.id, node]))
  const graph = doc.logic ?? EMPTY_GRAPH
  // Comment boxes first, and on a layer below, so they sit behind.
  const comments: CommentFlowNode[] = Object.values(graph.comments ?? {}).map(
    (comment) => {
      const old = before.get(comment.id)
      return {
        id: comment.id,
        type: 'comment',
        position: comment.at,
        width: comment.size.width,
        height: comment.size.height,
        zIndex: -1,
        data:
          old?.type === 'comment' && old.data.comment === comment
            ? old.data
            : { comment },
        selected: old?.selected ?? justAdded.has(comment.id),
        dragging: old?.dragging,
        measured: old?.measured,
      }
    },
  )
  const graphNodes = Object.values(graph.nodes).map(
    (graphNode): GraphFlowNode => {
      const found = before.get(graphNode.id)
      const old = found?.type === 'graph' ? found : undefined
      const element = graphNode.element
        ? doc.nodes[graphNode.element]
        : undefined
      const shown = element
        ? { name: element.name, className: element.className }
        : null
      const problem = elementProblem(doc, graphNode)
      const badSettings = settingsProblem(doc, graphNode)
      const pins = pinsOf(graph, graphNode)
      const wired = wiredInputs(doc, graphNode.id)
      // Pins and wired inputs are small objects made afresh each time, so
      // they're compared by their contents.
      const sameData =
        old &&
        old.data.graphNode === graphNode &&
        old.data.element?.name === shown?.name &&
        old.data.element?.className === shown?.className &&
        old.data.problem === problem &&
        old.data.settingsProblem === badSettings &&
        JSON.stringify(old.data.pins) === JSON.stringify(pins) &&
        JSON.stringify(old.data.wired) === JSON.stringify(wired)
      return {
        id: graphNode.id,
        type: 'graph',
        position: graphNode.at,
        data: sameData
          ? old.data
          : {
              graphNode,
              element: shown,
              problem,
              settingsProblem: badSettings,
              pins,
              wired,
            },
        selected: found?.selected ?? justAdded.has(graphNode.id),
        dragging: found?.dragging,
        measured: found?.measured,
      }
    },
  )
  return [...comments, ...graphNodes]
}

// For each of a graph node's value inputs that has a wire coming in, what
// the wire brings, as the node shows it in place of a box: a variable's
// name, or the title of the node it comes from ("Compare").
function wiredInputs(doc: UiDocument, id: GraphNodeId): Record<string, string> {
  const graph = doc.logic ?? EMPTY_GRAPH
  const wired: Record<string, string> = {}
  for (const wire of graph.wires) {
    if (wire.to !== id || isFlowWire(wire)) continue
    const source = graph.nodes[wire.from]
    if (!source) continue
    wired[toPinOf(wire)] = wiredLabel(doc, source)
  }
  return wired
}

// How a wired input names the node its value comes from: a variable's
// name, an element's property ("ShopWindow.Visible"), or the node's title.
function wiredLabel(doc: UiDocument, source: GraphNode): string {
  const graph = doc.logic ?? EMPTY_GRAPH
  if (source.kind === 'GetVariable') {
    return variableOf(graph, source)?.name ?? 'Get variable'
  }
  const { property } = settingsOf(source)
  if (source.kind === 'GetProperty' && property) {
    const element = source.element ? doc.nodes[source.element] : undefined
    return `${element?.name ?? '?'}.${property}`
  }
  return GRAPH_NODE_KINDS[source.kind].title
}
