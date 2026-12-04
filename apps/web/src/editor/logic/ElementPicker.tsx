import { type KeyboardEvent, useMemo, useState } from 'react'
import {
  elementChoices,
  GRAPH_NODE_KINDS,
  type GraphNode,
} from '../../model/graph.ts'
import { pathOf } from '../../model/warnings.ts'
import type { NodeId } from '../../model/types.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { ClassIcon } from '../panels/ClassIcon.tsx'
import { CheckIcon } from '../panels/icons.tsx'
import { menuKeys, useFloatingMenu } from './useFloatingMenu.ts'

// The element picker: opens from the element row on a graph node and lists
// the elements that node can use (any element, buttons only for "When
// pressed", text elements only for "Set text"), top to bottom as in the
// Explorer, with a search box. Each row shows the element's name and,
// dimmer, the path to its parent, so two elements with the same name can
// be told apart. The node's current
// element has a tick. Arrow keys and Enter work, like the Add node menu.
export function ElementPicker({
  x,
  y,
  graphNode,
  onPick,
  onClose,
}: {
  x: number // where it opens, in page pixels
  y: number
  graphNode: GraphNode
  onPick: (element: NodeId) => void
  onClose: () => void
}) {
  const { boxRef, position } = useFloatingMenu(x, y, onClose)
  const doc = useDocumentStore((state) => state.document)
  const [query, setQuery] = useState('')
  const choices = useMemo(
    () => elementChoices(doc, graphNode.kind, query),
    [doc, graphNode.kind, query],
  )
  // Start on the current element, if it's listed.
  const [highlight, setHighlight] = useState(() =>
    Math.max(0, choices.indexOf(graphNode.element ?? '')),
  )
  // Buttons only ("When pressed"), text elements only ("Set text"), or any.
  const need = GRAPH_NODE_KINDS[graphNode.kind].elements
  const what =
    need === 'buttons'
      ? 'buttons'
      : need === 'text'
        ? 'text elements'
        : need === 'textbox'
          ? 'TextBoxes'
          : null

  function onKeyDown(event: KeyboardEvent) {
    menuKeys(event, choices.length, setHighlight, () => {
      if (choices[highlight]) onPick(choices[highlight])
    })
  }

  return (
    <div
      ref={boxRef}
      role="menu"
      aria-label="Pick an element"
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
      className="fixed z-50 w-72 rounded-md bg-raised shadow-[0_8px_24px_rgb(0_0_0/0.5)] ring-1 ring-line"
      style={position}
    >
      <div className="p-1">
        <input
          autoFocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setHighlight(0)
          }}
          placeholder={`Search ${what ?? 'elements'}`}
          aria-label="Search elements"
          className="h-7 w-full rounded-sm bg-app px-2 text-body text-ink ring-1 ring-accent outline-none placeholder:text-muted"
        />
      </div>
      <div className="max-h-80 overflow-y-auto pb-1">
        {choices.length === 0 && (
          <p className="px-3 py-3 text-sm text-muted">
            {query
              ? `Nothing matches “${query}”.`
              : what
                ? `No ${what} yet. Add one on the Design side.`
                : 'No elements yet. Add some on the Design side.'}
          </p>
        )}
        {choices.map((id, i) => {
          const element = doc.nodes[id]
          const parentId = element.parentId!
          return (
            <button
              key={id}
              type="button"
              role="menuitem"
              onClick={() => onPick(id)}
              onPointerEnter={() => setHighlight(i)}
              className={`flex h-7 w-full items-center gap-2 px-3 text-left ${
                i === highlight ? 'bg-accent-soft' : ''
              }`}
            >
              <ClassIcon className={element.className} />
              <span className="shrink-0 truncate text-body text-ink">
                {element.name}
              </span>
              {/* The path to its parent, unless it's straight inside the
                  ScreenGui. It gives way first when space runs out. */}
              <span className="min-w-0 flex-1 truncate text-note text-muted">
                {parentId === doc.rootId ? '' : `in ${pathOf(doc, parentId)}`}
              </span>
              {id === graphNode.element && (
                <CheckIcon className="shrink-0 text-accent" />
              )}
            </button>
          )
        })}
      </div>
      <p className="border-t border-line px-3 pt-1.5 pb-1 text-note text-muted">
        {what
          ? `${what.charAt(0).toUpperCase()}${what.slice(1)} only`
          : 'Or drag one in from the Explorer'}
      </p>
    </div>
  )
}
