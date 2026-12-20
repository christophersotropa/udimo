import { setCommentsOpen, useComments } from '../../store/comments.ts'
import { CommentIcon } from '../panels/icons.tsx'
import { IconButton } from '../ui/Button.tsx'

// Opens and closes the Comments panel, in the top bar. Only there for
// projects that can have comments (cloud projects, while signed in), with
// a dot when any thread is open.
export function CommentsButton() {
  const projectId = useComments((state) => state.projectId)
  const open = useComments((state) => state.open)
  const openCount = useComments(
    (state) =>
      state.threads.filter((thread) => !thread.comment.resolved).length,
  )
  if (!projectId) return null
  return (
    <IconButton
      label={openCount ? `Comments (${openCount} open)` : 'Comments'}
      active={open}
      onClick={() => setCommentsOpen(!open)}
      className="relative"
    >
      <CommentIcon size={15} />
      {openCount > 0 && (
        <span
          aria-hidden
          className="absolute top-1 right-1 size-1.5 rounded-full bg-accent"
        />
      )}
    </IconButton>
  )
}
