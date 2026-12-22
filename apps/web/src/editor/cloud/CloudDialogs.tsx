import { useEffect, useState } from 'react'
import {
  type CloudProjectListItem,
  deleteProject,
  listProjects,
} from '../../cloud/projects.ts'
import { supabase } from '../../lib/supabase.ts'
import {
  listVersions,
  type ProjectVersion,
  VERSION_LABELS,
} from '../../cloud/versions.ts'
import { formatWhen, timeAgo } from '../../lib/timeAgo.ts'
import { useAuthStore } from '../../store/authStore.ts'
import { cloud, useCloud, useCloudDialogs } from '../../store/cloud.ts'
import { confirmReplace } from '../panels/confirmReplace.ts'
import { CloseIcon } from '../panels/icons.tsx'
import { Button, IconButton } from '../ui/Button.tsx'
import { Dialog } from '../ui/Dialog.tsx'
import { InviteDialog } from './InviteDialog.tsx'
import { messageOf } from './messageOf.ts'
import { Header } from './parts.tsx'
import { Share } from './Share.tsx'

// The cloud dialogs: Open from cloud (your projects), Version history,
// Share (Share.tsx), and the choice shown when a project was changed
// somewhere else. Mounted once, in the top bar; which one shows lives in
// useCloudDialogs (store/cloud.ts).
export function CloudDialogs() {
  const open = useCloudDialogs((state) => state.open)
  const show = useCloudDialogs((state) => state.show)
  if (!cloud) return null
  return (
    <>
      <Dialog
        open={open === 'projects'}
        onClose={() => show(null)}
        label="Open from cloud"
        width="w-[460px]"
      >
        <ProjectList onClose={() => show(null)} />
      </Dialog>
      <Dialog
        open={open === 'conflict'}
        onClose={() => show(null)}
        label="Project changed somewhere else"
        width="w-[400px]"
      >
        <ConflictChoice onClose={() => show(null)} />
      </Dialog>
      <Dialog
        open={open === 'history'}
        onClose={() => show(null)}
        label="Version history"
        width="w-[600px]"
      >
        <History onClose={() => show(null)} />
      </Dialog>
      <Dialog
        open={open === 'share'}
        onClose={() => show(null)}
        label="Share"
        width="w-[460px]"
      >
        <Share onClose={() => show(null)} />
      </Dialog>
      <Dialog
        open={open === 'removed'}
        onClose={() => show(null)}
        label="No longer in this project"
        width="w-[400px]"
      >
        <Removed onClose={() => show(null)} />
      </Dialog>
      {/* An invite link that needs a sign-in, or didn't work. */}
      <InviteDialog />
    </>
  )
}

// Your cloud projects and the ones shared with you, newest first. Click
// one to open it. Only your own can be deleted here (leaving a shared one
// is on the dashboard).
function ProjectList({ onClose }: { onClose: () => void }) {
  const openId = useCloud((state) => state.link?.projectId)
  const userId = useAuthStore((state) => state.account?.id)
  const [projects, setProjects] = useState<CloudProjectListItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Load the list when the dialog opens (it's only drawn while open).
  useEffect(() => {
    if (!supabase) return
    let current = true
    listProjects(supabase)
      .then((list) => current && setProjects(list))
      .catch((thrown) => current && setError(messageOf(thrown)))
    return () => {
      current = false
    }
  }, [])

  async function open(project: CloudProjectListItem) {
    if (!cloud || busy) return
    if (project.id !== openId && !(await confirmReplace())) return
    setBusy(true)
    try {
      await cloud.open(project.id)
      onClose()
    } catch (thrown) {
      setError(messageOf(thrown))
    } finally {
      setBusy(false)
    }
  }

  async function remove(project: CloudProjectListItem) {
    if (!supabase || busy) return
    const ok = window.confirm(
      `Delete “${project.name}” from the cloud? This can’t be undone.`,
    )
    if (!ok) return
    setBusy(true)
    try {
      await deleteProject(supabase, project.id)
      setProjects((list) => list?.filter((p) => p.id !== project.id) ?? null)
      // Deleted the open one: it's now just a design in this browser.
      if (project.id === openId) cloud?.unlink()
    } catch (thrown) {
      setError(messageOf(thrown))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col">
      <Header title="Open from cloud" onClose={onClose} />
      <div className="max-h-[60vh] overflow-y-auto py-1.5">
        {error && (
          <p role="alert" className="px-5 py-2 text-body text-danger">
            {error}
          </p>
        )}
        {!projects && !error && (
          <p className="px-5 py-3 text-body text-muted">Loading…</p>
        )}
        {projects?.length === 0 && (
          <p className="px-5 py-3 text-body text-muted">
            No cloud projects yet. Use File › Save to cloud.
          </p>
        )}
        <ul aria-busy={busy}>
          {projects?.map((project) => (
            <li key={project.id} className="group flex items-center pr-3">
              <button
                type="button"
                onClick={() => void open(project)}
                disabled={busy}
                className="flex min-w-0 flex-1 items-center gap-3 py-1.5 pr-2 pl-5 text-left hover:bg-hover focus-visible:bg-hover focus-visible:outline-none disabled:opacity-50"
              >
                <Thumbnail src={project.thumbnail} />
                <span className="min-w-0 flex-1 truncate text-body text-ink">
                  {project.name}
                </span>
                <span className="shrink-0 text-note text-muted">
                  {project.ownerId !== userId && 'Shared · '}
                  {project.id === openId
                    ? 'Open now'
                    : timeAgo(project.updatedAt)}
                </span>
              </button>
              <IconButton
                label={`Delete ${project.name}`}
                onClick={() => void remove(project)}
                disabled={busy || project.ownerId !== userId}
                className={
                  project.ownerId !== userId
                    ? 'invisible'
                    : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                }
              >
                <CloseIcon size={12} />
              </IconButton>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

// The open project's versions, newest first: pick one to see its picture,
// then restore it. Restoring keeps your current design in the history too,
// so it can be undone by restoring that.
function History({ onClose }: { onClose: () => void }) {
  const projectId = useCloud((state) => state.link?.projectId)
  const [versions, setVersions] = useState<ProjectVersion[] | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!supabase || !projectId) return
    let current = true
    listVersions(supabase, projectId)
      .then((list) => {
        if (!current) return
        setVersions(list)
        setChosen(list[0]?.id ?? null)
      })
      .catch((thrown) => current && setError(messageOf(thrown)))
    return () => {
      current = false
    }
  }, [projectId])

  async function restore(id: string) {
    if (!cloud || busy) return
    setBusy(true)
    try {
      await cloud.restore(id)
      onClose()
    } catch (thrown) {
      setError(messageOf(thrown))
    } finally {
      setBusy(false)
    }
  }

  const version = versions?.find((v) => v.id === chosen)
  return (
    <div className="flex flex-col">
      <Header title="Version history" onClose={onClose} />
      {error && (
        <p role="alert" className="px-5 pt-3 text-body text-danger">
          {error}
        </p>
      )}
      {!versions && !error && (
        <p className="px-5 py-3 text-body text-muted">Loading…</p>
      )}
      {versions?.length === 0 && (
        <p className="px-5 py-3 text-body text-muted">
          No versions yet. One is added each time you Save to cloud.
        </p>
      )}
      {versions && versions.length > 0 && (
        <div className="grid grid-cols-[13rem_1fr]">
          <ul className="max-h-[60vh] overflow-y-auto border-r border-line py-1.5">
            {versions.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  onClick={() => setChosen(v.id)}
                  aria-pressed={v.id === chosen}
                  className={`flex w-full flex-col px-4 py-1.5 text-left focus-visible:outline-none ${
                    v.id === chosen
                      ? 'bg-select-soft'
                      : 'hover:bg-hover focus-visible:bg-hover'
                  }`}
                >
                  <span className="text-body text-ink">
                    {formatWhen(v.createdAt)}
                  </span>
                  <span className="text-note text-muted">
                    {VERSION_LABELS[v.kind]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-3 p-4">
            {version?.thumbnail ? (
              <img
                src={version.thumbnail}
                alt={`The design at ${formatWhen(version.createdAt)}`}
                className="aspect-video w-full rounded-sm bg-app object-contain ring-1 ring-line"
              />
            ) : (
              <div className="flex aspect-video w-full items-center justify-center rounded-sm bg-app text-note text-muted ring-1 ring-line">
                No picture
              </div>
            )}
            <div className="flex justify-end">
              <Button
                variant="primary"
                disabled={!version || busy}
                onClick={() => version && void restore(version.id)}
              >
                Restore this version
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// A project's picture, or an empty box of the same size before it has one
// (saved before pictures existed, or only ever saved from the Logic side).
function Thumbnail({ src }: { src: string | null }) {
  return src ? (
    <img
      src={src}
      alt=""
      className="h-9 w-16 shrink-0 rounded-sm bg-app object-contain ring-1 ring-line"
    />
  ) : (
    <span className="h-9 w-16 shrink-0 rounded-sm bg-app ring-1 ring-line" />
  )
}

// The open project is gone for you: its owner removed you, or deleted it.
// The design stays open as a local one (cloudSync's lostAccess).
function Removed({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex flex-col">
      <Header title="No longer in this project" onClose={onClose} />
      <div className="flex flex-col gap-4 px-5 py-4">
        <p className="text-body text-muted">
          You were removed from this project, or it was deleted. Your copy stays
          open here, saved in this browser only.
        </p>
        <div className="flex justify-end">
          <Button onClick={onClose}>OK</Button>
        </div>
      </div>
    </div>
  )
}

// Saving was refused because the project changed since it was opened here.
// Your version is safe in this browser either way.
function ConflictChoice({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function choose(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
      onClose()
    } catch (thrown) {
      setError(messageOf(thrown))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col">
      <Header title="Changed somewhere else" onClose={onClose} />
      <div className="flex flex-col gap-4 px-5 py-4">
        <p className="text-body text-muted">
          This project was saved from another tab or computer, so cloud saving
          is paused. Open the newer one (your changes here are dropped), or keep
          yours as a new project.
        </p>
        {error && (
          <p role="alert" className="text-body text-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button
            disabled={busy}
            onClick={() => void choose(() => cloud!.openNewer())}
          >
            Open the newer one
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => void choose(() => cloud!.keepMineAsNew())}
          >
            Keep mine as new
          </Button>
        </div>
      </div>
    </div>
  )
}
