import { type MouseEvent, type ReactNode, useEffect, useState } from 'react'
import { editorUrl, type EditorRequest } from '../app/editorRequest.ts'
import { PROVIDERS } from '../auth/account.ts'
import {
  type CloudProjectListItem,
  CloudError,
  listProjects,
} from '../cloud/projects.ts'
import { PlusIcon } from '../editor/panels/icons.tsx'
import { Logo } from '../editor/topbar/Logo.tsx'
import { Button } from '../editor/ui/Button.tsx'
import { supabase } from '../lib/supabase.ts'
import { timeAgo } from '../lib/timeAgo.ts'
import { useAuthStore } from '../store/authStore.ts'
import { getBrowserStorage } from '../store/autosave.ts'
import {
  type DeviceDesign,
  readDeviceDesign,
  wouldLoseWork,
} from './deviceDesign.ts'

// The dashboard: a new blank project, the design on this device, and, when
// you're signed in, your cloud projects, the most recently changed first.
// Every card is a link into the editor (app/editorRequest.ts).
export function Dashboard() {
  const status = useAuthStore((state) => state.status)
  const account = useAuthStore((state) => state.account)
  // Read once: the editor isn't open in this tab, so it can't change here.
  const [device] = useState(() => readDeviceDesign(getBrowserStorage()))
  const [projects, setProjects] = useState<CloudProjectListItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (status !== 'signedIn' || !supabase) return
    let current = true // ignore a late answer after signing out
    listProjects(supabase)
      .then((list) => current && setProjects(list))
      .catch(
        (thrown: unknown) =>
          current &&
          setError(
            thrown instanceof CloudError
              ? thrown.message
              : 'Couldn’t load your projects. Check your connection.',
          ),
      )
    return () => {
      current = false
    }
  }, [status])

  const signedIn = status === 'signedIn'
  // This device's design gets its own card unless it's one of the cloud
  // projects listed (then that card stands for it).
  const deviceIsListed =
    !!device?.projectId && !!projects?.some((p) => p.id === device.projectId)

  return (
    <div className="min-h-svh">
      <header className="flex h-12 items-center gap-3 border-b border-line bg-panel px-5">
        <a
          href="/"
          className="flex items-center gap-2 rounded text-body font-semibold focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span className="flex text-ink">
            <Logo size={20} />
          </span>
          Udimo
        </a>
        <span className="mr-auto" />
        {signedIn && account && (
          <>
            {account.avatarUrl ? (
              <img
                src={account.avatarUrl}
                alt=""
                className="size-6 rounded-full bg-raised"
              />
            ) : null}
            <span className="text-body text-muted">{account.name}</span>
            <Button
              variant="ghost"
              onClick={() => void useAuthStore.getState().signOut()}
            >
              Sign out
            </Button>
          </>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8">
        <h1 className="text-title font-semibold">Projects</h1>

        {error && (
          <p role="alert" className="mt-3 text-body text-danger">
            {error}
          </p>
        )}

        <ul className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
          <li>
            <ProjectCard
              request={{ kind: 'blank' }}
              device={device}
              picture={
                <span className="flex size-9 items-center justify-center rounded-full bg-raised text-muted ring-1 ring-line group-hover:text-ink">
                  <PlusIcon />
                </span>
              }
              plain
              title="New blank project"
              detail={signedIn ? 'Saved to the cloud' : 'An empty ScreenGui'}
            />
          </li>

          {device && !deviceIsListed && (
            <li>
              <ProjectCard
                request={{ kind: 'device' }}
                device={device}
                picture={
                  <span className="text-note text-muted">
                    {device.elements === 1
                      ? '1 element'
                      : `${device.elements} elements`}
                  </span>
                }
                title={device.name}
                detail="On this device"
              />
            </li>
          )}

          {projects?.map((project) => (
            <li key={project.id}>
              <ProjectCard
                request={{ kind: 'project', id: project.id }}
                device={device}
                picture={
                  project.thumbnail ? (
                    <img
                      src={project.thumbnail}
                      alt=""
                      className="size-full object-contain"
                    />
                  ) : null
                }
                title={project.name}
                detail={
                  project.id === device?.projectId
                    ? `Open on this device · ${timeAgo(project.updatedAt)}`
                    : `Edited ${timeAgo(project.updatedAt)}`
                }
              />
            </li>
          ))}
        </ul>

        {signedIn && !projects && !error && (
          <p className="mt-4 text-body text-muted">Loading your projects…</p>
        )}
        {signedIn && projects?.length === 0 && (
          <p className="mt-4 text-body text-muted">
            No cloud projects yet. Start one above.
          </p>
        )}
        {status === 'signedOut' && <SignInRow />}
      </main>
    </div>
  )
}

// One card: a picture (or a stand-in) and two lines, linking to the editor.
// Before leaving, it asks if that would replace unsaved work on this device.
function ProjectCard({
  request,
  device,
  picture,
  title,
  detail,
  plain = false,
}: {
  request: EditorRequest
  device: DeviceDesign | null
  picture: ReactNode
  title: string
  detail: string
  /** The New card: a dashed outline instead of the game screen. */
  plain?: boolean
}) {
  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    if (!wouldLoseWork(device, request)) return
    const ok = window.confirm(
      `This replaces “${device?.name}” on this device, which isn’t saved ` +
        'anywhere else. Use Save project in the editor first to keep it. ' +
        'Continue?',
    )
    if (!ok) event.preventDefault()
  }

  return (
    <a
      href={editorUrl(request)}
      onClick={onClick}
      className={`group flex flex-col overflow-hidden rounded-md bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        plain
          ? 'outline-1 -outline-offset-1 outline-line outline-dashed hover:outline-muted'
          : 'ring-1 ring-line hover:ring-muted'
      }`}
    >
      <span
        className={`flex aspect-video items-center justify-center ${
          plain ? '' : 'screen-checker'
        }`}
      >
        {picture}
      </span>
      <span className="border-t border-line px-3 py-2.5">
        <span className="block truncate text-body text-ink">{title}</span>
        <span className="block truncate text-note text-muted">{detail}</span>
      </span>
    </a>
  )
}

// Signed out: one line on what an account adds, and the ways to sign in.
function SignInRow() {
  const providers = useAuthStore((state) => state.providers)
  const error = useAuthStore((state) => state.error)
  return (
    <section className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-5">
      <p className="mr-auto text-body text-muted">
        Sign in to save projects to the cloud and open them anywhere.
      </p>
      <div className="flex gap-2">
        {PROVIDERS.map((provider) => {
          const ready = providers?.has(provider.id) ?? false
          return (
            <Button
              key={provider.id}
              disabled={!ready}
              title={ready ? undefined : 'Not set up yet'}
              onClick={() => void useAuthStore.getState().signIn(provider.id)}
            >
              {provider.label}
            </Button>
          )
        })}
      </div>
      {error && (
        <p role="alert" className="w-full text-body text-danger">
          {error}
        </p>
      )}
    </section>
  )
}
