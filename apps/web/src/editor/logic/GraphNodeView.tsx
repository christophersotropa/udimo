import {
  Handle,
  type Node,
  type NodeProps,
  Position,
  useUpdateNodeInternals,
} from '@xyflow/react'
import { memo, useContext, useEffect, useRef } from 'react'
import {
  type ElementProblem,
  GRAPH_NODE_KINDS,
  type GraphNode,
  type GraphNodeKind,
  type Pins,
  settingsOf,
  usesProperty,
} from '../../model/graph.ts'
import type { ClassName } from '../../model/types.ts'
import { ClassIcon } from '../panels/ClassIcon.tsx'
import { ChevronDownIcon } from '../panels/icons.tsx'
import { NodeSettingsFields } from './NodeSettingsFields.tsx'
import { PickElementContext } from './pickElement.ts'

// One graph node as React Flow draws it. `data` carries the graph node
// itself, the element it points at and what's wrong with it, if anything
// (all looked up by LogicEditor, so this component doesn't read the store).
export type GraphFlowNode = Node<
  {
    graphNode: GraphNode
    element: { name: string; className: ClassName } | null
    problem: ElementProblem | null
    // What's wrong with its other settings (settingsProblem), if anything.
    settingsProblem: string | null
    pins: Pins
    // Its value inputs with a wire coming in, and what each brings.
    wired: Record<string, string>
  },
  'graph'
>

// A value node's dot is its value's colour. (Whole class names, so
// Tailwind finds them: it can't see one pieced together at runtime.)
const TYPE_DOT = { number: 'bg-number', boolean: 'bg-boolean' } as const

// What the element row says when its element can't be used, or there's
// none yet, for each kind of element a node needs.
const ELEMENT_LABELS = {
  buttons: { unsuitable: 'Not a button', pick: 'Pick a button' },
  text: { unsuitable: 'Not text', pick: 'Pick a text element' },
  textbox: { unsuitable: 'Not a TextBox', pick: 'Pick a TextBox' },
  any: { unsuitable: 'Can’t use', pick: 'Pick an element' },
  none: { unsuitable: '', pick: '' },
}

// Kinds with settings boxes get a wider card, so values like a UDim2 fit.
const WIDE: GraphNodeKind[] = [
  'SetText',
  'SetProperty',
  'Tween',
  'SetVariable',
  'GetProperty',
  'TextSubmitted', // its title is long
  'OnClientEvent',
  'FireServer',
]

// A card: a header with the node's role (a coloured dot, and "Event",
// "Action" or "Value") and title, then the element it works on (a button
// that opens the element picker, which also says when there's none yet or
// it's gone), then its other settings, if it has any (NodeSettingsFields).
// Wires join the round pins (React Flow calls them handles):
// - flow pins, on the header: "in" on the left (actions only: events start
//   a chain, so nothing leads into them) and "next" on the right. A
//   Branch's True and False are on their own rows.
// - value pins, filled with their type's colour: a value node's output on
//   the header's right, and inputs on the left of the rows they fill.
// memo: React Flow redraws nodes often while you drag; this skips a node
// whose props didn't change.
export const GraphNodeView = memo(function GraphNodeView({
  id,
  data,
  selected,
}: NodeProps<GraphFlowNode>) {
  const { graphNode, element, problem, settingsProblem, pins, wired } = data
  const pickElement = useContext(PickElementContext)
  // React Flow measures where a node's pins are when it first draws it.
  // When pins come or go (picking a variable gives Get variable its
  // output), it has to measure again, or wires can't find the new ones.
  // (Not when it first draws: measuring is React Flow's own job then.)
  const updateNodeInternals = useUpdateNodeInternals()
  const pinsKey = JSON.stringify(pins)
  const measuredPins = useRef(pinsKey)
  useEffect(() => {
    if (measuredPins.current === pinsKey) return
    measuredPins.current = pinsKey
    updateNodeInternals(id)
  }, [id, pinsKey, updateNodeInternals])
  const info = GRAPH_NODE_KINDS[graphNode.kind]
  const hasElement = info.elements !== 'none'
  // Something worth flagging (a property the element doesn't have, a
  // deleted variable), not just unfinished (nothing picked yet).
  const settings = settingsOf(graphNode)
  const flagged =
    settingsProblem !== null &&
    ((usesProperty(graphNode.kind) && settings.property !== null) ||
      settingsProblem === 'its variable was deleted')
  const warn = problem === 'deleted' || problem === 'unsuitable' || flagged
  const { unsuitable, pick } = ELEMENT_LABELS[info.elements]
  const dot =
    info.role === 'event'
      ? 'bg-event'
      : info.role === 'action'
        ? 'bg-action'
        : pins.output
          ? TYPE_DOT[pins.output]
          : 'bg-muted'
  return (
    <div
      title={info.hint}
      className={`${WIDE.includes(graphNode.kind) ? 'w-64' : 'w-52'} rounded-md bg-raised text-body shadow-[0_6px_18px_rgb(0_0_0/0.35)] ring-1 ${
        selected ? 'ring-select' : warn ? 'ring-warn/60' : 'ring-line'
      }`}
    >
      {/* relative: the header's pins sit halfway down it. */}
      <div
        className={`relative flex h-8 items-center gap-2 px-2.5 ${hasElement ? 'border-b border-line' : ''}`}
      >
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${dot}`} />
        <span className="flex-1 truncate font-medium text-ink">
          {info.title}
        </span>
        <span className="text-note text-muted">
          {info.role === 'event'
            ? 'Event'
            : info.role === 'action'
              ? 'Action'
              : 'Value'}
        </span>
        {pins.flowIn && (
          <Handle
            type="target"
            id="in"
            position={Position.Left}
            className="graph-handle"
          />
        )}
        {pins.flowOut.includes('next') && (
          <Handle
            type="source"
            id="next"
            position={Position.Right}
            className="graph-handle"
          />
        )}
        {pins.output && (
          <Handle
            type="source"
            id="value"
            position={Position.Right}
            className={`graph-handle value-pin ${pins.output}`}
          />
        )}
      </div>
      {/* nodrag: pressing it opens the picker instead of moving the node. */}
      {hasElement && (
        <button
          type="button"
          // The card's bottom row, unless settings follow: round its corners.
          className={`nodrag flex h-8 w-full items-center gap-2 px-2.5 text-left hover:bg-hover ${
            WIDE.includes(graphNode.kind) || flagged ? '' : 'rounded-b-md'
          }`}
          title={
            problem === 'deleted'
              ? 'Its element was deleted. Pick another, or undo the delete.'
              : 'Pick an element, or drag one in from the Explorer'
          }
          onClick={(event) =>
            pickElement(
              graphNode.id,
              event.currentTarget.getBoundingClientRect(),
            )
          }
        >
          {problem === 'deleted' ? (
            <span className="flex-1 truncate text-warn">⚠ Element deleted</span>
          ) : element ? (
            <>
              <ClassIcon className={element.className} />
              <span
                className={`flex-1 truncate ${warn ? 'text-warn' : 'text-ink'}`}
              >
                {element.name}
              </span>
              {problem === 'unsuitable' && (
                <span className="text-note text-warn">{unsuitable}</span>
              )}
            </>
          ) : (
            <span className="flex-1 truncate text-muted">{pick}</span>
          )}
          <ChevronDownIcon className="shrink-0 text-muted" />
        </button>
      )}
      <NodeSettingsFields
        node={graphNode}
        className={element?.className ?? null}
        pins={pins}
        wired={wired}
      />
      {flagged && (
        <p className="border-t border-line px-2.5 py-1.5 text-note text-warn">
          ⚠ {settingsProblem}
        </p>
      )}
    </div>
  )
})
