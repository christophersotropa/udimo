import { useState } from 'react'
import { type Account, PROVIDERS } from '../../auth/account.ts'
import { useAuthStore } from '../../store/authStore.ts'
import { AccountDialog } from './AccountDialog.tsx'
import { ChevronDownIcon } from '../panels/icons.tsx'
import { MenuItem, MenuSeparator, Popover } from '../ui/Popover.tsx'

// The privacy policy and terms of service, plain pages in public/.
const PRIVACY_URL = '/privacy.html'
const TERMS_URL = '/terms.html'

// The account button, just left of Export. Signed out, it's a quiet
// "Sign in" whose menu offers Roblox, GitHub and Google, with one line
// saying an account is optional. Signed in, it shows your picture, and its
// menu your name and Sign out. With no Supabase project (a fork, say) it isn't shown,
// and Udimo works local only, as before.
export function AccountMenu() {
  const status = useAuthStore((state) => state.status)
  const account = useAuthStore((state) => state.account)
  const error = useAuthStore((state) => state.error)
  const [settingsOpen, setSettingsOpen] = useState(false)

  if (status === 'unavailable') return null
  // A placeholder the same size while the saved session is checked, so the
  // bar doesn't jump when the button appears.
  if (status === 'loading') {
    return <div aria-hidden className="size-7 rounded-full bg-raised" />
  }

  return (
    <>
      <Popover
        align="right"
        width="w-60"
        trigger={({ open, toggle }) =>
          account ? (
            <button
              type="button"
              onClick={toggle}
              aria-expanded={open}
              aria-haspopup="menu"
              aria-label={`Account: ${account.name}${error ? ' (something went wrong)' : ''}`}
              title={account.name}
              className={`flex h-7 items-center gap-1 rounded-full pr-1 pl-0.5 focus-visible:outline-2 focus-visible:outline-accent ${
                open ? 'bg-hover' : 'hover:bg-hover'
              }`}
            >
              <span className="relative flex">
                <Avatar account={account} size={24} />
                {/* A red dot when something failed (signing out, say). */}
                {error && (
                  <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-danger" />
                )}
              </span>
              <ChevronDownIcon className="text-muted" />
            </button>
          ) : (
            <button
              type="button"
              onClick={toggle}
              aria-expanded={open}
              aria-haspopup="menu"
              aria-label={
                error ? 'Sign in (the last sign-in failed)' : undefined
              }
              className={`relative flex h-7 items-center rounded px-2.5 text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                open
                  ? 'bg-hover text-ink'
                  : 'text-muted hover:bg-hover hover:text-ink'
              }`}
            >
              Sign in
              {/* A red dot when the last sign-in failed; the menu says why. */}
              {error && (
                <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-danger" />
              )}
            </button>
          )
        }
      >
        {(close) =>
          account ? (
            <SignedInMenu
              account={account}
              close={close}
              openSettings={() => setSettingsOpen(true)}
            />
          ) : (
            <SignedOutMenu />
          )
        }
      </Popover>
      {account && (
        <AccountDialog
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </>
  )
}

function SignedOutMenu() {
  const providers = useAuthStore((state) => state.providers)
  const error = useAuthStore((state) => state.error)
  const signIn = useAuthStore((state) => state.signIn)

  return (
    <>
      {error && (
        <p role="alert" className="px-3 pt-1 pb-1.5 text-note text-danger">
          {error}
        </p>
      )}
      {PROVIDERS.map((provider) => {
        // Until Supabase's settings arrive, every row is offered; after,
        // one that isn't turned on yet is greyed out.
        const ready = providers === null || providers.has(provider.id)
        return (
          <MenuItem
            key={provider.id}
            onClick={() => void signIn(provider.id)}
            disabled={!ready}
            hint={ready ? undefined : 'Not set up yet'}
          >
            Continue with {provider.label}
          </MenuItem>
        )
      })}
      <MenuSeparator />
      {/* The guest notice: one line on what you keep without an account. */}
      <p className="px-3 py-1 text-note text-muted">
        Optional. Your work saves in this browser either way.
      </p>
      <PrivacyLink />
    </>
  )
}

function SignedInMenu({
  account,
  close,
  openSettings,
}: {
  account: Account
  close: () => void
  openSettings: () => void
}) {
  const signOut = useAuthStore((state) => state.signOut)
  const error = useAuthStore((state) => state.error)

  return (
    <>
      <div className="flex items-center gap-2.5 px-3 py-1.5">
        <Avatar account={account} size={28} />
        <div className="min-w-0">
          <p className="truncate text-body text-ink">{account.name}</p>
          {account.detail && (
            <p className="truncate text-note text-muted">{account.detail}</p>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="px-3 pb-1 text-note text-danger">
          {error}
        </p>
      )}
      <MenuSeparator />
      <MenuItem
        onClick={() => {
          close()
          openSettings()
        }}
      >
        Account settings…
      </MenuItem>
      <MenuItem
        onClick={() => {
          close()
          void signOut()
        }}
      >
        Sign out
      </MenuItem>
      <PrivacyLink />
    </>
  )
}

// The privacy policy and terms, in one row. They open in a new tab, so the
// editor (and your work) stays where it is.
function PrivacyLink() {
  const link =
    'rounded-sm text-note text-muted underline-offset-2 hover:text-ink hover:underline focus-visible:text-ink focus-visible:underline focus-visible:outline-none'
  return (
    <p className="flex gap-1.5 px-3 py-1 text-note text-faint">
      <a
        href={PRIVACY_URL}
        target="_blank"
        rel="noreferrer"
        role="menuitem"
        className={link}
      >
        Privacy
      </a>
      ·
      <a
        href={TERMS_URL}
        target="_blank"
        rel="noreferrer"
        role="menuitem"
        className={link}
      >
        Terms
      </a>
    </p>
  )
}

// Your picture from the provider, or your first letter when there's none
// (or it fails to load). no-referrer: some providers (Google) refuse to send
// a picture when told which site is asking.
function Avatar({ account, size }: { account: Account; size: number }) {
  const [failed, setFailed] = useState(false)
  const style = { width: size, height: size }
  if (account.avatarUrl && !failed) {
    return (
      <img
        src={account.avatarUrl}
        alt=""
        referrerPolicy="no-referrer"
        style={style}
        className="shrink-0 rounded-full bg-raised object-cover"
        onError={() => setFailed(true)}
      />
    )
  }
  return (
    <span
      aria-hidden
      style={style}
      className="flex shrink-0 items-center justify-center rounded-full bg-accent-soft text-note font-semibold text-accent"
    >
      {account.name.charAt(0).toUpperCase()}
    </span>
  )
}
