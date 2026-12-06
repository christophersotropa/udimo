import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  compileLogic,
  leftOutReason,
  LOGIC_SCRIPT_NAME,
} from '../../export/logic.ts'
import { highlightLuau, type TokenKind } from '../../lib/luauHighlight.ts'
import { GRAPH_NODE_KINDS, type GraphNodeId } from '../../model/graph.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { CODE_PREVIEW_WIDTH, useViewStore } from '../../store/viewStore.ts'
import { CheckIcon, CloseIcon, CopyIcon } from '../panels/icons.tsx'
import { StripLine } from '../panels/PanelResizer.tsx'
import { useStripDrag } from '../panels/useStripDrag.ts'
import { IconButton } from '../ui/Button.tsx'

// The code preview beside the logic graph: the LocalScript the graph
// exports as (export/logic.ts), rewritten as you edit, so you can see
// what each node turns into. The selected graph nodes' lines light up
// and scroll into view; a selected node that isn't in the script says
// why. Read-only: the graph is where you change it.

// Each token kind's colour (index.css has the --color-code-* tokens).
const TOKEN_CLASS: Record<TokenKind, string> = {
  comment: 'text-code-comment',
  string: 'text-code-string',
  keyword: 'text-code-keyword',
  number: 'text-code-number',
  plain: 'text-ink',
}

// memo: the graph redraws on every frame of a drag; this only redraws
// when the selection (a new array only when it really changes) does.
export const CodePreview = memo(function CodePreview({
  selected,
}: {
  selected: GraphNodeId[]
}) {
  const doc = useDocumentStore((state) => state.document)
  // Compiled again only when the document changes (not on selection).
  const compiled = useMemo(() => compileLogic(doc), [doc])
  const lines = useMemo(
    () => compiled?.source.split('\n').slice(0, -1) ?? [],
    [compiled],
  )
  const selectedSet = useMemo(() => new Set(selected), [selected])
  const lit = (i: number) =>
    compiled?.lines[i].some((id) => selectedSet.has(id)) ?? false

  // Selected nodes that have no lines, and why.
  const leftOut = selected.flatMap((id) => {
    const reason = leftOutReason(doc, compiled, id)
    const node = doc.logic?.nodes[id]
    return reason && node
      ? [{ id, title: GRAPH_NODE_KINDS[node.kind].title, reason }]
      : []
  })

  // When the selection changes, bring its first line into view.
  const bodyRef = useRef<HTMLDivElement>(null)
  const selectionKey = selected.join(' ')
  useEffect(() => {
    bodyRef.current
      ?.querySelector('[data-lit]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [selectionKey])

  const [copied, setCopied] = useState(false)
  async function copy() {
    if (!compiled) return
    try {
      await navigator.clipboard.writeText(compiled.source)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      useViewStore.getState().showNotice('Couldn’t copy to the clipboard')
    }
  }

  const width = useViewStore((state) => state.codePreviewWidth)

  return (
    <aside
      aria-label="Code preview"
      className="relative flex min-h-0 flex-col border-l border-line bg-panel"
      style={{ width }}
    >
      <CodeResizer width={width} />
      <div className="flex h-9 shrink-0 items-center gap-2 pr-1.5 pl-3">
        <h2 className="text-body font-semibold text-ink">Code</h2>
        <span className="flex-1 truncate font-mono text-note text-muted">
          LocalScript “{LOGIC_SCRIPT_NAME}”
        </span>
        <IconButton
          label={copied ? 'Copied' : 'Copy the script'}
          onClick={copy}
          disabled={!compiled}
        >
          {copied ? <CheckIcon className="text-accent" /> : <CopyIcon />}
        </IconButton>
        <IconButton
          label="Hide the code preview"
          onClick={() => useViewStore.getState().setCodePreview(false)}
        >
          <CloseIcon />
        </IconButton>
      </div>

      {leftOut.map(({ id, title, reason }) => (
        <p
          key={id}
          className="mx-2.5 mb-2 rounded-sm bg-raised px-2.5 py-1.5 text-xs text-muted ring-1 ring-line"
        >
          <span className="text-ink">“{title}”</span> isn’t in the script:{' '}
          {reason}.
        </p>
      ))}

      {compiled ? (
        <div
          ref={bodyRef}
          className="min-h-0 flex-1 overflow-auto border-t border-line py-2 font-mono text-xs leading-5 select-text"
        >
          {/* w-max: long lines scroll sideways instead of wrapping, like
              a code editor; min-w-full keeps each line's band full width. */}
          <div className="w-max min-w-full">
            {lines.map((line, i) => (
              <div
                key={i}
                data-lit={lit(i) || undefined}
                className={`flex border-l-2 pr-3 ${
                  lit(i) ? 'border-select bg-select-soft' : 'border-transparent'
                }`}
              >
                <span
                  aria-hidden
                  className={`w-9 shrink-0 pr-3 text-right select-none ${
                    lit(i) ? 'text-select' : 'text-faint'
                  }`}
                >
                  {i + 1}
                </span>
                <code className="whitespace-pre [tab-size:4]">
                  {highlightLuau(line).map((token, j) => (
                    <span key={j} className={TOKEN_CLASS[token.kind]}>
                      {token.text}
                    </span>
                  ))}
                </code>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid flex-1 place-items-center border-t border-line px-6 text-center">
          <p className="text-body text-muted">
            No script yet. Wire an event to an action and pick their elements,
            and the LocalScript appears here as you build it.
          </p>
        </div>
      )}
    </aside>
  )
})

// The preview's left edge: drag it (or focus it and use the arrow keys) to
// make the preview wider or narrower, like the side panels' edges.
// Double-click puts it back. Dragging left makes it wider.
function CodeResizer({ width }: { width: number }) {
  const { setCodePreviewWidth } = useViewStore.getState()
  const { dragging, handlers } = useStripDrag(
    (event) => ({ x: event.clientX, width }),
    (start, event) =>
      setCodePreviewWidth(start.width - (event.clientX - start.x)),
  )
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the code preview"
      aria-valuenow={width}
      aria-valuemin={CODE_PREVIEW_WIDTH.min}
      aria-valuemax={CODE_PREVIEW_WIDTH.max}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      {...handlers}
      onDoubleClick={() => setCodePreviewWidth(CODE_PREVIEW_WIDTH.default)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 40 : 10
        const dx = { ArrowLeft: step, ArrowRight: -step }[event.key]
        if (dx === undefined) return
        event.preventDefault()
        setCodePreviewWidth(width + dx)
      }}
      // 8px wide, centred on the border, above the code.
      className="group absolute inset-y-0 left-0 z-20 flex w-2 -translate-x-1/2 cursor-col-resize touch-none outline-none"
    >
      <StripLine dragging={dragging} vertical />
    </div>
  )
}
