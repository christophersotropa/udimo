import {
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { editorUrl, type EditorRequest } from '../app/editorRequest.ts'
import { type Template, TEMPLATES } from '../app/templates/index.ts'
import { PROVIDERS } from '../auth/account.ts'
import {
  type CloudProjectListItem,
  CloudError,
  deleteProject,
  listProjects,
} from '../cloud/projects.ts'
import { removeMember } from '../cloud/members.ts'
import { ChevronDownIcon, PlusIcon } from '../editor/panels/icons.tsx'
import { Logo } from '../editor/topbar/Logo.tsx'
import { Button } from '../editor/ui/Button.tsx'
import { supabase } from '../lib/supabase.ts'
import type { UiDocument } from '../model/types.ts'
import { timeAgo } from '../lib/timeAgo.ts'
import { useAuthStore } from '../store/authStore.ts'
import { getBrowserStorage } from '../store/autosave.ts'
import { CardMenu, DeleteDialog, type MenuPoint } from './DeleteProject.tsx'
import { DesignPreview } from './DesignPreview.tsx'
import {
  type DeviceDesign,
  forgetDeviceDesign,
  readDeviceDesign,
  unlinkDeviceDesign,
  wouldLoseWork,
} from './deviceDesign.ts'

// The dashboard, in two groups of cards. Start new: a blank project and a
// Templates card that folds the templates out beside it. Recent: the design
// on this device and, when you're signed in, your cloud projects, the most
// recently changed first, with the ones other people shared with you among
// them. Every card is a link into the editor (app/editorRequest.ts);
// right-clicking a Recent card offers Delete (or Leave, for a shared one).

// Each template's document, built the first time the templates are shown:
// its card's picture is drawn from it (DesignPreview.tsx).
let templateCards: { template: Template; document: UiDocument }[] | null = null
function getTemplateCards() {
  templateCards ??= TEMPLATES.map((template) => ({
    template,
    document: template.make(),
  }))
  return templateCards
}

/** Where the browser remembers whether the templates are folded out. */
const TEMPLATES_OPEN_KEY = 'udimo:templates-open'

/**
 * What a right-click can delete: this device's design or a cloud project.
 * A `shared` project is someone else's, so you leave it instead.
 */
type DeleteTarget =
  | { kind: 'device'; name: string }
  | { kind: 'project'; id: string; name: string; shared: boolean }

/** What every card shares: a panel with a picture over two lines. */
const CARD =
  'flex flex-col overflow-hidden rounded-md bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4'

export function Dashboard() {
  const status = useAuthStore((state) => state.status)
  const account = useAuthStore((state) => state.account)
  // Read when the page opens, and again after a delete changes it: the
  // editor isn't open in this tab, so nothing else changes it here.
  const [device, setDevice] = useState(() =>
    readDeviceDesign(getBrowserStorage()),
  )
  const [templatesOpen, setTemplatesOpen] = useState(
    () => getBrowserStorage()?.getItem(TEMPLATES_OPEN_KEY) === 'yes',
  )
  // A right-click menu that's showing, and the delete being asked about.
  const [menu, setMenu] = useState<
    (MenuPoint & { target: DeleteTarget }) | null
  >(null)
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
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

  function toggleTemplates() {
    const open = !templatesOpen
    setTemplatesOpen(open)
    try {
      getBrowserStorage()?.setItem(TEMPLATES_OPEN_KEY, open ? 'yes' : 'no')
    } catch {
      // Storage full or blocked: it just isn't remembered.
    }
  }

  /** Opens the right-click menu for a card, in place of the browser's. */
  const menuFor = (target: DeleteTarget) => (event: MouseEvent) => {
    event.preventDefault()
    setMenu({ x: event.clientX, y: event.clientY, target })
  }

  // Carries out the delete the dialog confirmed. Throws when the cloud
  // refuses, and the dialog shows why.
  async function deleteConfirmed() {
    const storage = getBrowserStorage()
    if (!deleting) return
    if (deleting.kind === 'device') {
      if (storage) forgetDeviceDesign(storage)
    } else {
      if (!supabase) return
      if (deleting.shared) {
        // Someone else's project: take yourself out of it. It stays theirs.
        if (!account) return
        await removeMember(supabase, deleting.id, account.id)
      } else {
        await deleteProject(supabase, deleting.id)
      }
      setProjects((list) => list?.filter((p) => p.id !== deleting.id) ?? null)
      // Deleted (or left) the one open on this device: that copy is now just
      // a design in this browser, as when it's deleted from inside the editor.
      if (deleting.id === device?.projectId && storage) {
        unlinkDeviceDesign(storage)
      }
    }
    setDevice(readDeviceDesign(storage))
    setDeleting(null)
  }
  // This device's design gets its own card unless it's one of the cloud
  // projects listed (then that card stands for it).
  const deviceIsListed =
    !!device?.projectId && !!projects?.some((p) => p.id === device.projectId)
  const hasRecent = (!!device && !deviceIsListed) || !!projects?.length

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

        <h2 className="mt-6 text-body font-semibold text-muted">Start new</h2>
        <ul className={`mt-3 ${GRID}`}>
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
              title="Blank project"
              detail={signedIn ? 'Saved to the cloud' : 'An empty ScreenGui'}
            />
          </li>
          <li>
            <button
              type="button"
              aria-expanded={templatesOpen}
              onClick={toggleTemplates}
              className={`group ${CARD} w-full text-left outline-1 -outline-offset-1 outline-line outline-dashed hover:outline-muted`}
            >
              <span className="flex aspect-video items-center justify-center">
                <span className="flex size-9 items-center justify-center rounded-full bg-raised text-muted ring-1 ring-line group-hover:text-ink">
                  <ChevronDownIcon
                    className={templatesOpen ? 'rotate-90' : '-rotate-90'}
                  />
                </span>
              </span>
              <span className="border-t border-line px-3 py-2.5">
                <span className="block truncate text-body text-ink">
                  Templates
                </span>
                <span className="block truncate text-note text-muted">
                  {templatesOpen
                    ? 'Hide the examples'
                    : `${TEMPLATES.length} examples to start from`}
                </span>
              </span>
            </button>
          </li>
          {templatesOpen &&
            getTemplateCards().map(({ template, document }) => (
              <li key={template.id}>
                <ProjectCard
                  request={{ kind: 'template', id: template.id }}
                  device={device}
                  picture={<DesignPreview document={document} />}
                  title={template.name}
                  detail={template.detail}
                />
              </li>
            ))}
        </ul>

        {hasRecent && (
          <>
            <h2 className="mt-9 text-body font-semibold text-muted">Recent</h2>
            <ul className={`mt-3 ${GRID}`}>
              {device && !deviceIsListed && (
                <li>
                  <ProjectCard
                    request={{ kind: 'device' }}
                    device={device}
                    picture={
                      device.elements > 0 ? (
                        <DesignPreview document={device.document} />
                      ) : (
                        <span className="text-note text-muted">Empty</span>
                      )
                    }
                    title={device.name}
                    detail="On this device"
                    onContextMenu={menuFor({
                      kind: 'device',
                      name: device.name,
                    })}
                  />
                </li>
              )}

              {projects?.map((project) => {
                const shared = project.ownerId !== account?.id
                const edited = timeAgo(project.updatedAt)
                return (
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
                        shared
                          ? `Shared with you · ${edited}`
                          : project.id === device?.projectId
                            ? `Open on this device · ${edited}`
                            : `Edited ${edited}`
                      }
                      onContextMenu={menuFor({
                        kind: 'project',
                        id: project.id,
                        name: project.name,
                        shared,
                      })}
                    />
                  </li>
                )
              })}
            </ul>
          </>
        )}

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

      {menu && (
        <CardMenu
          at={menu}
          action={leaving(menu.target) ? 'Leave' : 'Delete'}
          onClose={closeMenu}
          onDelete={() => {
            setDeleting(menu.target)
            setMenu(null)
          }}
        />
      )}
      <DeleteDialog
        name={deleting?.name ?? null}
        action={deleting && leaving(deleting) ? 'Leave' : 'Delete'}
        note={
          deleting?.kind !== 'project'
            ? 'It’s only saved in this browser. This can’t be undone.'
            : deleting.shared
              ? 'You won’t be able to open or edit it until you’re invited again.'
              : 'It’s removed from the cloud, with its version history. This can’t be undone.'
        }
        onConfirm={deleteConfirmed}
        onClose={() => setDeleting(null)}
      />
    </div>
  )
}

/** True for someone else's project, which you leave instead of deleting. */
const leaving = (target: DeleteTarget) =>
  target.kind === 'project' && target.shared

// One card: a picture (or a stand-in) and two lines, linking to the editor.
// Before leaving, it asks if that would replace unsaved work on this device.
function ProjectCard({
  request,
  device,
  picture,
  title,
  detail,
  plain = false,
  onContextMenu,
}: {
  request: EditorRequest
  device: DeviceDesign | null
  picture: ReactNode
  title: string
  detail: string
  /** The New card: a dashed outline instead of the game screen. */
  plain?: boolean
  /** A right-click on the card (its menu), for cards that have one. */
  onContextMenu?: (event: MouseEvent) => void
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
      onContextMenu={onContextMenu}
      className={`group ${CARD} ${
        plain
          ? 'outline-1 -outline-offset-1 outline-line outline-dashed hover:outline-muted'
          : 'ring-1 ring-line hover:ring-muted'
      }`}
    >
      <span
        className={`relative flex aspect-video items-center justify-center ${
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
  // The landing page's "Sign in" link ends in #sign-in. The browser looks
  // for that spot before this row exists, so bring it into view here.
  const rowRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (window.location.hash === '#sign-in') {
      rowRef.current?.scrollIntoView({ block: 'center' })
    }
  }, [])
  return (
    <section
      ref={rowRef}
      id="sign-in"
      className="mt-8 flex scroll-mt-6 flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-5"
    >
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
