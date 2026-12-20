import { useEffect, useState } from 'react'
import {
  disableInvite,
  enableInvite,
  getInviteToken,
  inviteUrl,
  listMembers,
  type ProjectMember,
  removeMember,
} from '../../cloud/members.ts'
import {
  disableShare,
  enableShare,
  getShareToken,
  shareUrl,
} from '../../cloud/sharing.ts'
import { supabase } from '../../lib/supabase.ts'
import { useCloud } from '../../store/cloud.ts'
import { tellRemoved } from '../../store/presence.ts'
import { Button } from '../ui/Button.tsx'
import { messageOf } from './messageOf.ts'
import { Header } from './parts.tsx'

// The Share dialog, for the open project's owner. Two links, each made,
// copied and turned off the same way:
//   View link: anyone who has it can look at the project, signed in or not.
//   Edit link: whoever opens it signed in joins the project as an editor.
// Under them, the people who joined, each with a Remove button.
export function Share({ onClose }: { onClose: () => void }) {
  const projectId = useCloud((state) => state.link?.projectId)
  const client = supabase
  if (!client || !projectId) return null

  return (
    <div className="flex flex-col">
      <Header title="Share" onClose={onClose} />
      <div className="flex flex-col gap-5 px-5 py-4">
        <LinkSection
          key={`view-${projectId}`}
          title="View link"
          help="Anyone with the link can view this project, but not change it."
          load={() => getShareToken(client, projectId)}
          enable={() => enableShare(client, projectId)}
          disable={() => disableShare(client, projectId)}
          toUrl={(token) => shareUrl(token, window.location)}
        />
        <LinkSection
          key={`edit-${projectId}`}
          title="Edit link"
          help="Anyone who opens the link and signs in can edit this project."
          load={() => getInviteToken(client, projectId)}
          enable={() => enableInvite(client, projectId)}
          disable={() => disableInvite(client, projectId)}
          toUrl={(token) => inviteUrl(token, window.location)}
        />
        <Members key={projectId} projectId={projectId} />
      </div>
    </div>
  )
}

// One link: its line of help, then either a Create button or the link with
// Copy and Turn off. `load`, `enable` and `disable` are the database calls.
function LinkSection({
  title,
  help,
  load,
  enable,
  disable,
  toUrl,
}: {
  title: string
  help: string
  load: () => Promise<string | null>
  enable: () => Promise<string>
  disable: () => Promise<void>
  toUrl: (token: string) => string
}) {
  // undefined while checking; null when there's no link.
  const [token, setToken] = useState<string | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  // Check once, when the dialog opens (it's only drawn while open). `load`
  // is a new function on every draw, so it's left out of the list on purpose.
  useEffect(() => {
    let current = true
    load()
      .then((found) => current && setToken(found))
      .catch((thrown) => current && setError(messageOf(thrown)))
    return () => {
      current = false
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function run(action: () => Promise<string | null>) {
    setBusy(true)
    setError(null)
    try {
      setToken(await action())
      setCopied(false)
    } catch (thrown) {
      setError(messageOf(thrown))
    } finally {
      setBusy(false)
    }
  }

  const link = token ? toUrl(token) : null
  async function copy() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      setError('Couldn’t copy. Select the link and copy it yourself.')
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-body font-semibold text-ink">{title}</h3>
          <p className="text-body text-muted">{help}</p>
        </div>
        {token === null && (
          <Button
            className="shrink-0"
            disabled={busy}
            onClick={() => void run(enable)}
          >
            Create link
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-body text-danger">
          {error}
        </p>
      )}
      {link && (
        <div className="flex gap-2">
          <input
            readOnly
            value={link}
            aria-label={title}
            onFocus={(event) => event.currentTarget.select()}
            className="h-7 min-w-0 flex-1 rounded bg-app px-2 font-mono text-note text-ink ring-1 ring-line focus:ring-accent focus:outline-none"
          />
          <Button onClick={() => void copy()}>
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await disable()
                return null
              })
            }
          >
            Turn off
          </Button>
        </div>
      )}
    </section>
  )
}

// The people who joined through the edit link. Nothing is drawn until
// someone has.
function Members({ projectId }: { projectId: string }) {
  const [members, setMembers] = useState<ProjectMember[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!supabase) return
    let current = true
    listMembers(supabase, projectId)
      .then((list) => current && setMembers(list))
      .catch((thrown) => current && setError(messageOf(thrown)))
    return () => {
      current = false
    }
  }, [projectId])

  async function remove(member: ProjectMember) {
    if (!supabase) return
    setBusy(true)
    setError(null)
    try {
      await removeMember(supabase, projectId, member.userId)
      tellRemoved(member.userId) // their editor closes the project now
      setMembers((list) => list.filter((m) => m.userId !== member.userId))
    } catch (thrown) {
      setError(messageOf(thrown))
    } finally {
      setBusy(false)
    }
  }

  if (members.length === 0 && !error) return null
  return (
    <section className="flex flex-col gap-1.5 border-t border-line pt-4">
      <h3 className="text-body font-semibold text-ink">Can edit</h3>
      {error && (
        <p role="alert" className="text-body text-danger">
          {error}
        </p>
      )}
      <ul className="max-h-48 overflow-y-auto">
        {members.map((member) => {
          const name = member.name ?? 'Someone'
          return (
            <li key={member.userId} className="flex items-center gap-2.5 py-1">
              <Picture member={member} name={name} />
              <span className="min-w-0 flex-1 truncate text-body text-ink">
                {name}
              </span>
              <Button
                variant="ghost"
                disabled={busy}
                aria-label={`Remove ${name}`}
                onClick={() => void remove(member)}
              >
                Remove
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// Their picture from the provider, or their first letter when there's none
// (or it fails to load), like your own in the account menu.
function Picture({ member, name }: { member: ProjectMember; name: string }) {
  const [failed, setFailed] = useState(false)
  if (member.avatarUrl && !failed) {
    return (
      <img
        src={member.avatarUrl}
        alt=""
        referrerPolicy="no-referrer"
        className="size-6 shrink-0 rounded-full bg-raised object-cover"
        onError={() => setFailed(true)}
      />
    )
  }
  return (
    <span
      aria-hidden
      className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-note font-semibold text-accent"
    >
      {name.charAt(0).toUpperCase()}
    </span>
  )
}
