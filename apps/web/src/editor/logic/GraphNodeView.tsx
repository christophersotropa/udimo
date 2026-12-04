import { Handle, type Node, type NodeProps, Position } from '@xyflow/react'
import { memo, useContext } from 'react'
import {
  type ElementProblem,
  GRAPH_NODE_KINDS,
  type GraphNode,
  type GraphNodeKind,
  settingsOf,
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
  },
  'graph'
>

// Kinds with settings boxes get a wider card, so values like a UDim2 fit.
const WIDE: GraphNodeKind[] = ['SetText', 'SetProperty', 'Tween']

// A card: a header with the node's role (a coloured dot, and "Event" or
// "Action") and title, then the element it works on (a button that opens
// the element picker, which also says when there's none yet or it's
// gone), then its other settings, if it has any (NodeSettingsFields).
// Wires join the round handles: "in" on the left (actions only: events
// start a chain, so nothing leads into them) and "next" on the right.
// memo: React Flow redraws nodes often while you drag; this skips a node
// whose props didn't change.
export const GraphNodeView = memo(function GraphNodeView({
  data,
  selected,
}: NodeProps<GraphFlowNode>) {
  const { graphNode, element, problem, settingsProblem } = data
  const pickElement = useContext(PickElementContext)
  const info = GRAPH_NODE_KINDS[graphNode.kind]
  const isEvent = info.role === 'event'
  const hasElement = info.elements !== 'none'
  // A property the element doesn't have is worth flagging; one not picked
  // yet is just unfinished.
  const badProperty =
    settingsProblem !== null && settingsOf(graphNode).property !== null
  const warn = problem === 'deleted' || problem === 'unsuitable' || badProperty
  const unsuitable =
    info.elements === 'buttons'
      ? 'Not a button'
      : info.elements === 'text'
        ? 'Not text'
        : 'Can’t use'
  const pick =
    info.elements === 'buttons'
      ? 'Pick a button'
      : info.elements === 'text'
        ? 'Pick a text element'
        : 'Pick an element'
  return (
    <div
      title={info.hint}
      className={`${WIDE.includes(graphNode.kind) ? 'w-64' : 'w-52'} rounded-md bg-raised text-body shadow-[0_6px_18px_rgb(0_0_0/0.35)] ring-1 ${
        selected ? 'ring-select' : warn ? 'ring-warn/60' : 'ring-line'
      }`}
    >
      <div
        className={`flex h-8 items-center gap-2 px-2.5 ${hasElement ? 'border-b border-line' : ''}`}
      >
        <span
          aria-hidden
          className={`size-2 shrink-0 rounded-full ${isEvent ? 'bg-event' : 'bg-action'}`}
        />
        <span className="flex-1 truncate font-medium text-ink">
          {info.title}
        </span>
        <span className="text-note text-muted">
          {isEvent ? 'Event' : 'Action'}
        </span>
      </div>
      {/* nodrag: pressing it opens the picker instead of moving the node. */}
      {hasElement && (
        <button
          type="button"
          // The card's bottom row, unless settings follow: round its corners.
          className={`nodrag flex h-8 w-full items-center gap-2 px-2.5 text-left hover:bg-hover ${
            WIDE.includes(graphNode.kind) || badProperty ? '' : 'rounded-b-md'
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
      />
      {badProperty && (
        <p className="border-t border-line px-2.5 py-1.5 text-note text-warn">
          ⚠ {settingsProblem}
        </p>
      )}
      {!isEvent && (
        <Handle
          type="target"
          id="in"
          position={Position.Left}
          className="graph-handle"
        />
      )}
      <Handle
        type="source"
        id="next"
        position={Position.Right}
        className="graph-handle"
      />
    </div>
  )
})
