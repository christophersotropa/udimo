import { type Node, NodeResizer, type NodeProps } from '@xyflow/react'
import { memo } from 'react'
import { COMMENT_COLORS, type GraphComment } from '../../model/graph.ts'
import { useDocumentStore } from '../../store/documentStore.ts'

// A comment box as React Flow draws it: a tinted area behind graph nodes,
// with a title and a colour along its top. Drag it by any empty part to
// move it (with the graph nodes inside it, see LogicEditor); select it to
// get resize handles on its edges and corners.
export type CommentFlowNode = Node<{ comment: GraphComment }, 'comment'>

const store = useDocumentStore.getState

export const CommentView = memo(function CommentView({
  data,
  selected,
}: NodeProps<CommentFlowNode>) {
  const { comment } = data
  // The next colour round, for the swatch button.
  const nextColor =
    COMMENT_COLORS[
      (COMMENT_COLORS.indexOf(comment.color) + 1) % COMMENT_COLORS.length
    ]
  return (
    <div
      className={`comment-box comment-${comment.color} h-full w-full rounded-md ring-1 ${
        selected ? 'ring-select' : 'ring-transparent'
      }`}
    >
      {/* A whole resize is one undo step. */}
      <NodeResizer
        isVisible={selected}
        minWidth={160}
        minHeight={80}
        handleClassName="comment-resize-handle"
        lineClassName="comment-resize-line"
        onResizeStart={() => store().beginGroup()}
        onResizeEnd={() => store().endGroup()}
        onResize={(_, box) =>
          store().updateComment(comment.id, {
            at: { x: Math.round(box.x), y: Math.round(box.y) },
            size: {
              width: Math.round(box.width),
              height: Math.round(box.height),
            },
          })
        }
      />
      <div className="flex h-8 items-center gap-2 px-2.5">
        {/* nodrag: pressing these edits the box instead of moving it. */}
        <button
          type="button"
          aria-label={`Colour: ${comment.color} (click for ${nextColor})`}
          title="Change the colour"
          onClick={() =>
            store().updateComment(comment.id, { color: nextColor })
          }
          className="comment-swatch nodrag size-3 shrink-0 rounded-full ring-1 ring-ink/30"
        />
        <input
          aria-label="Comment title"
          value={comment.title}
          spellCheck={false}
          onChange={(event) =>
            store().updateComment(comment.id, { title: event.target.value })
          }
          // One visit to the box is one undo step.
          onFocus={() => store().beginGroup()}
          onBlur={() => store().endGroup()}
          className="nodrag min-w-0 flex-1 rounded-sm bg-transparent px-1 text-body font-semibold text-ink outline-none focus:bg-app/60 focus:ring-1 focus:ring-accent"
        />
      </div>
    </div>
  )
})
