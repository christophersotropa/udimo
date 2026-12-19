import { leaveSharedLink, makeCopy } from '../app/shareLink.ts'
import { useShareView } from '../store/shareView.ts'
import { Button } from './ui/Button.tsx'

// The strip under the top bar while a shared link is open: whose project
// this is, that it's view only, and the two ways out. Always drawn (empty
// otherwise), so the editor's grid rows never shift.
export function ShareBanner() {
  const view = useShareView((state) => state.view)
  if (!view) return <div />

  return (
    <div
      role="status"
      className="flex h-9 items-center justify-between gap-3 border-b border-line bg-raised px-3 text-body"
    >
      <p className="min-w-0 truncate">
        {view.status === 'loading' && (
          <span className="text-muted">Opening shared project…</span>
        )}
        {view.status === 'ready' && (
          <>
            <span className="text-ink">{view.name}</span>
            <span className="text-muted"> · View only</span>
          </>
        )}
        {view.status === 'failed' && (
          <span className="text-warn">{view.error}</span>
        )}
      </p>
      <div className="flex shrink-0 gap-2">
        {view.status === 'ready' && (
          <Button onClick={() => void makeCopy()}>Make a copy</Button>
        )}
        <Button variant="ghost" onClick={leaveSharedLink}>
          Back to my design
        </Button>
      </div>
    </div>
  )
}
