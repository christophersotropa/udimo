import { type ButtonHTMLAttributes, useState } from 'react'
import {
  MAX_COMMENT_LENGTH,
  type ProjectComment,
  type Thread,
} from '../../cloud/comments.ts'
import { personColor } from '../../cloud/presence.ts'
import { NO_ACCOUNT_ID } from '../../lib/localComments.ts'
import { timeAgo } from '../../lib/timeAgo.ts'
import { useAuthStore } from '../../store/authStore.ts'
import {
  canComment,
  postComment,
  removeComment,
  resolveThread,
  setCommentsOpen,
  setShowResolved,
  useComments,
} from '../../store/comments.ts'
import { useDocumentStore } from '../../store/documentStore.ts'
import { CheckBoxInput } from '../ui/Checkbox.tsx'
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx'
import { Button, IconButton } from '../ui/Button.tsx'
import { CloseIcon } from '../panels/icons.tsx'
import { Face } from '../topbar/People.tsx'

// The Comments panel: floats over the right edge of the canvas while open
// (the Comments button in the top bar, a pin on the canvas, or Comment in
// the right-click menu opens it). At the top, a box to comment on the
// selected element; below, every thread, newest first. Threads on the
// selected element are marked with a bar in the accent colour.
export function CommentsPanel() {
  const open = useComments((state) => state.open)
  const allowed = useComments(canComment)
  if (!open || !allowed) return null
  return (
    <aside
      aria-label="Comments"
      className="absolute top-2 right-2 bottom-2 z-20 flex w-80 flex-col rounded bg-panel shadow-2xl shadow-black/50 ring-1 ring-line select-text"
    >
      <header className="flex h-9 shrink-0 items-center justify-between pr-1 pl-3">
        <h2 className="text-body font-semibold text-ink">Comments</h2>
        <IconButton
          label="Close comments"
          onClick={() => setCommentsOpen(false)}
        >
          <CloseIcon />
        </IconButton>
      </header>
      <NewComment />
      <ThreadList />
    </aside>
  )
}

// The box for a new comment on the one selected element.
function NewComment() {
  const target = useDocumentStore((state) =>
    state.selection.length === 1 ? state.selection[0] : null,
  )
  const name = useDocumentStore((state) =>
    target ? state.document.nodes[target]?.name : undefined,
  )
  if (!target || name === undefined) {
    return (
      <p className="border-b border-line px-3 pb-3 text-note text-muted">
        Select an element to comment on it.
      </p>
    )
  }
  return (
    <div className="border-b border-line px-3 pb-3">
      {/* A new key per element, so switching element starts a fresh box. */}
      <Composer
        key={target}
        label={`Comment on ${name}`}
        placeholder={`Comment on ${name}`}
        submitLabel="Comment"
        onSubmit={(body) => postComment(target, body)}
      />
    </div>
  )
}

function ThreadList() {
  const threads = useComments((state) => state.threads)
  const showResolved = useComments((state) => state.showResolved)
  const error = useComments((state) => state.error)
  const shown = showResolved
    ? threads
    : threads.filter((thread) => !thread.comment.resolved)
  const resolvedCount =
    threads.length - threads.filter((t) => !t.comment.resolved).length
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {error && (
        <p role="alert" className="px-3 pt-2 text-note text-danger">
          {error}
        </p>
      )}
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {shown.map((thread) => (
          <ThreadItem key={thread.comment.id} thread={thread} />
        ))}
      </ul>
      {shown.length === 0 && (
        <p className="px-3 py-3 text-note text-muted">No open comments.</p>
      )}
      {resolvedCount > 0 && (
        <label className="flex h-9 shrink-0 items-center gap-2 border-t border-line px-3 text-note text-muted">
          <CheckBoxInput checked={showResolved} onChange={setShowResolved} />
          Show resolved ({resolvedCount})
        </label>
      )}
    </div>
  )
}

function ThreadItem({ thread }: { thread: Thread }) {
  const { comment, replies } = thread
  const [replying, setReplying] = useState(false)
  const selected = useDocumentStore(
    (state) =>
      state.selection.length === 1 && state.selection[0] === comment.nodeId,
  )
  const name = useDocumentStore(
    (state) => state.document.nodes[comment.nodeId]?.name,
  )
  const select = useDocumentStore((state) => state.select)

  return (
    <li
      className={`border-b border-l-2 border-b-line px-3 py-2.5 ${
        selected ? 'border-l-accent' : 'border-l-transparent'
      } ${comment.resolved ? 'opacity-60' : ''}`}
    >
      {/* Which element it's on. Clicking selects it on the canvas. */}
      {name === undefined ? (
        <p className="mb-1.5 text-note text-faint">Deleted element</p>
      ) : (
        <button
          type="button"
          onClick={() => select(comment.nodeId)}
          className="mb-1.5 max-w-full truncate rounded-sm text-note text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          {name}
        </button>
      )}
      <CommentBody comment={comment} />
      {replies.length > 0 && (
        <ul className="mt-2 flex flex-col gap-2 border-l border-line pl-3">
          {replies.map((reply) => (
            <li key={reply.id}>
              <CommentBody comment={reply} />
            </li>
          ))}
        </ul>
      )}
      {replying ? (
        <div className="mt-2">
          <Composer
            label="Reply"
            placeholder="Reply"
            submitLabel="Reply"
            autoFocus
            onCancel={() => setReplying(false)}
            onSubmit={async (body) => {
              const done = await postComment(comment.nodeId, body, comment.id)
              if (done) setReplying(false)
              return done
            }}
          />
        </div>
      ) : (
        <div className="mt-1.5 -ml-2 flex gap-1">
          {!comment.resolved && (
            <QuietButton onClick={() => setReplying(true)}>Reply</QuietButton>
          )}
          <QuietButton
            onClick={() => void resolveThread(comment.id, !comment.resolved)}
          >
            {comment.resolved ? 'Reopen' : 'Resolve'}
          </QuietButton>
        </div>
      )}
    </li>
  )
}

// One comment: who wrote it and when, then the text. Your own comments
// can be deleted, and on the local design every comment is yours.
function CommentBody({ comment }: { comment: ProjectComment }) {
  const myId = useAuthStore((state) => state.account?.id)
  const local = useComments((state) => state.local)
  // The "Delete this comment?" dialog is showing.
  const [deleting, setDeleting] = useState(false)
  const name =
    comment.authorName ??
    (comment.authorId === NO_ACCOUNT_ID ? 'You' : 'Someone')
  return (
    <div>
      <div className="flex items-center gap-2">
        <Face
          person={{
            userId: comment.authorId,
            name,
            avatarUrl: comment.authorAvatarUrl,
            color: personColor(comment.authorId),
          }}
        />
        <span className="min-w-0 truncate text-body text-ink">{name}</span>
        <span className="shrink-0 text-note text-faint">
          {timeAgo(comment.createdAt)}
        </span>
        {(local || comment.authorId === myId) && (
          <QuietButton className="ml-auto" onClick={() => setDeleting(true)}>
            Delete
          </QuietButton>
        )}
        <ConfirmDialog
          open={deleting}
          title="Delete this comment?"
          note={
            comment.parentId
              ? 'This can’t be undone.'
              : 'Its replies go with it. This can’t be undone.'
          }
          action="Delete"
          onConfirm={() => {
            setDeleting(false)
            void removeComment(comment.id)
          }}
          onClose={() => setDeleting(false)}
        />
      </div>
      <p className="mt-1 text-body break-words whitespace-pre-wrap text-ink">
        {comment.body}
      </p>
    </div>
  )
}

// A text box with a send button. Enter adds a new line; ⌘Enter (or
// Ctrl+Enter) sends, like most chat tools. The text is cleared only once
// it was saved, so nothing typed is lost when saving fails.
function Composer({
  label,
  placeholder,
  submitLabel,
  autoFocus = false,
  onSubmit,
  onCancel,
}: {
  label: string
  placeholder: string
  submitLabel: string
  autoFocus?: boolean
  onSubmit: (body: string) => Promise<boolean>
  onCancel?: () => void
}) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const empty = text.trim() === ''

  const send = async () => {
    if (empty || sending) return
    setSending(true)
    const done = await onSubmit(text)
    setSending(false)
    if (done) setText('')
  }

  return (
    <div className="flex flex-col gap-2">
      <textarea
        aria-label={label}
        placeholder={placeholder}
        autoFocus={autoFocus}
        value={text}
        maxLength={MAX_COMMENT_LENGTH}
        rows={2}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            void send()
          }
          if (event.key === 'Escape' && onCancel) onCancel()
        }}
        className="w-full resize-none rounded-sm bg-app px-2 py-1.5 text-body text-ink ring-1 ring-line outline-none placeholder:text-faint hover:ring-hover focus:ring-accent"
      />
      <div className="flex justify-end gap-1.5">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button disabled={empty || sending} onClick={() => void send()}>
          {submitLabel}
        </Button>
      </div>
    </div>
  )
}

function QuietButton({
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={`h-6 rounded-sm px-2 text-note text-muted hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent ${className}`}
      {...rest}
    />
  )
}
