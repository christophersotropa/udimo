import {
  canComment,
  setCommentsOpen,
  useComments,
} from '../../store/comments.ts'
import { CommentIcon } from '../panels/icons.tsx'
import { IconButton } from '../ui/Button.tsx'

// Opens and closes the Comments panel, in the top bar. Only there when the
// design can have comments (not while viewing a shared link), with a dot
// when any thread is open.
export function CommentsButton() {
  const allowed = useComments(canComment)
  const open = useComments((state) => state.open)
  const openCount = useComments(
    (state) =>
      state.threads.filter((thread) => !thread.comment.resolved).length,
  )
  if (!allowed) return null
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
