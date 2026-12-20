import { dismissInvite, useInvite } from '../../app/inviteLink.ts'
import { PROVIDERS } from '../../auth/account.ts'
import { useAuthStore } from '../../store/authStore.ts'
import { Button } from '../ui/Button.tsx'
import { Dialog } from '../ui/Dialog.tsx'
import { Header } from './parts.tsx'

// Shown when an invite link (app/inviteLink.ts) needs you: to sign in
// before you can join, or to tell you the link didn't work. While joining
// goes well there's nothing to show: the project just opens.
export function InviteDialog() {
  const invite = useInvite((state) => state.invite)
  const providers = useAuthStore((state) => state.providers)
  const authError = useAuthStore((state) => state.error)
  const open = invite?.status === 'signIn' || invite?.status === 'failed'

  return (
    <Dialog
      open={open}
      onClose={dismissInvite}
      label="Join a project"
      width="w-[400px]"
    >
      <div className="flex flex-col">
        <Header
          title={
            invite?.status === 'failed' ? 'Couldn’t join' : 'Join a project'
          }
          onClose={dismissInvite}
        />
        <div className="flex flex-col gap-4 px-5 py-4">
          {invite?.status === 'failed' && (
            <p role="alert" className="text-body text-muted">
              {invite.error}
            </p>
          )}
          {invite?.status === 'signIn' && (
            <>
              <p className="text-body text-muted">
                You’ve been invited to edit a project. Sign in to open it.
              </p>
              {authError && (
                <p role="alert" className="text-body text-danger">
                  {authError}
                </p>
              )}
              <div className="flex gap-2">
                {PROVIDERS.map((provider) => {
                  const ready = providers?.has(provider.id) ?? false
                  return (
                    <Button
                      key={provider.id}
                      disabled={!ready}
                      title={ready ? undefined : 'Not set up yet'}
                      onClick={() =>
                        void useAuthStore.getState().signIn(provider.id)
                      }
                    >
                      {provider.label}
                    </Button>
                  )
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}
