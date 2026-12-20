import { useEffect, useState } from 'react'
import {
  countStored,
  deleteAccount,
  exportProjects,
  type StoredCounts,
} from '../../cloud/account.ts'
import { CloudError } from '../../cloud/projects.ts'
import { downloadTextFile } from '../../lib/download.ts'
import { supabase } from '../../lib/supabase.ts'
import { useAuthStore } from '../../store/authStore.ts'
import { cloud } from '../../store/cloud.ts'
import { useViewStore } from '../../store/viewStore.ts'
import { CloseIcon } from '../panels/icons.tsx'
import { Button, IconButton } from '../ui/Button.tsx'
import { Dialog } from '../ui/Dialog.tsx'

const CONFIRM_WORD = 'delete'

// Account settings: what's stored for you, a download of your projects,
// and deleting the account (with everything in it).
export function AccountDialog({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  return (
    <Dialog open={open} onClose={onClose} label="Account" width="w-[440px]">
      <AccountSettings onClose={onClose} />
    </Dialog>
  )
}

function AccountSettings({ onClose }: { onClose: () => void }) {
  const account = useAuthStore((state) => state.account)
  const [counts, setCounts] = useState<StoredCounts | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [typed, setTyped] = useState('')

  const userId = account?.id
  useEffect(() => {
    if (!supabase || !userId) return
    let current = true
    countStored(supabase, userId)
      .then((found) => current && setCounts(found))
      .catch((thrown) => current && setError(messageOf(thrown)))
    return () => {
      current = false
    }
  }, [userId])

  if (!account || !supabase) return null
  const client = supabase

  async function download() {
    if (!account) return
    setBusy(true)
    setError(null)
    try {
      const text = await exportProjects(client, {
        id: account.id,
        name: account.name,
      })
      downloadTextFile('udimo-account-export.json', text, 'application/json')
    } catch (thrown) {
      setError(messageOf(thrown))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true)
    setError(null)
    try {
      await deleteAccount(client)
      // The account is gone; forget it here too. The design in this
      // browser stays, as a local design.
      cloud?.unlink()
      await client.auth.signOut({ scope: 'local' })
      onClose()
      useViewStore.getState().showNotice('Your account was deleted.')
    } catch (thrown) {
      setError(messageOf(thrown))
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between border-b border-line py-2.5 pr-3 pl-5">
        <h2 className="text-title font-semibold">Account</h2>
        <IconButton label="Close" onClick={onClose}>
          <CloseIcon size={14} />
        </IconButton>
      </div>

      <div className="flex flex-col gap-5 px-5 py-4">
        <section className="flex flex-col gap-1">
          <p className="text-body text-ink">{account.name}</p>
          {account.detail && (
            <p className="text-note text-muted">{account.detail}</p>
          )}
        </section>

        <RobloxLink busy={busy} />

        <section className="flex flex-col gap-2">
          <h3 className="text-note font-semibold text-muted">Your data</h3>
          <p className="text-body text-ink">
            {counts
              ? `${plural(counts.projects, 'cloud project')}, ${plural(counts.versions, 'version')}`
              : 'Counting…'}
          </p>
          <div className="flex items-center justify-between gap-3">
            <a
              href="/privacy.html"
              target="_blank"
              rel="noreferrer"
              className="text-note text-muted underline-offset-2 hover:text-ink hover:underline"
            >
              What Udimo stores
            </a>
            <Button disabled={busy} onClick={() => void download()}>
              Download all projects
            </Button>
          </div>
        </section>

        {error && (
          <p role="alert" className="text-body text-danger">
            {error}
          </p>
        )}

        <section className="flex flex-col gap-2 border-t border-line pt-4">
          <h3 className="text-note font-semibold text-danger">
            Delete account
          </h3>
          <p className="text-body text-muted">
            Deletes your account, cloud projects, versions and share links. This
            can’t be undone.
          </p>
          <div className="flex gap-2">
            <input
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              placeholder={`Type ${CONFIRM_WORD} to confirm`}
              aria-label={`Type ${CONFIRM_WORD} to confirm`}
              autoComplete="off"
              className="h-7 min-w-0 flex-1 rounded bg-app px-2 text-body text-ink ring-1 ring-line placeholder:text-faint focus:ring-danger focus:outline-none"
            />
            <Button
              disabled={busy || typed.trim().toLowerCase() !== CONFIRM_WORD}
              onClick={() => void remove()}
              className="text-danger"
            >
              Delete account
            </Button>
          </div>
        </section>
      </div>
    </div>
  )
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

function messageOf(error: unknown): string {
  if (error instanceof CloudError) return error.message
  return 'Couldn’t reach the cloud. Check your connection.'
}

// The Roblox account linked to this one. Roblox features (images by asset
// ID, uploads) need one; linking leaves for Roblox's page and comes back
// (authStore's linkRoblox). Unlinking is offered only when the account
// has another way to sign in, so nobody is locked out.
function RobloxLink({ busy }: { busy: boolean }) {
  const account = useAuthStore((state) => state.account)
  const authError = useAuthStore((state) => state.error)
  const linkRoblox = useAuthStore((state) => state.linkRoblox)
  const unlinkRoblox = useAuthStore((state) => state.unlinkRoblox)
  const [working, setWorking] = useState(false)
  if (!account) return null
  const { roblox } = account
  const name = roblox?.username ? `@${roblox.username}` : roblox?.displayName

  async function run(action: () => Promise<void>) {
    setWorking(true)
    await action()
    setWorking(false)
  }

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-note font-semibold text-muted">Roblox</h3>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-body text-ink">
          {roblox ? `Linked as ${name ?? 'a Roblox account'}` : 'Not linked'}
        </p>
        {!roblox ? (
          <Button
            disabled={busy || working}
            onClick={() => void run(linkRoblox)}
          >
            Link Roblox account
          </Button>
        ) : account.identityCount > 1 ? (
          <Button
            variant="ghost"
            disabled={busy || working}
            onClick={() => {
              if (window.confirm('Unlink this Roblox account?'))
                void run(unlinkRoblox)
            }}
          >
            Unlink
          </Button>
        ) : null}
      </div>
      {!roblox && (
        <p className="text-note text-muted">
          Needed for Roblox images and uploads.
        </p>
      )}
      {authError && (
        <p role="alert" className="text-note text-danger">
          {authError}
        </p>
      )}
    </section>
  )
}
