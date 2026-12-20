// Whether this browser looks signed in, for the landing page's account
// link ("Sign in" or "Projects").
//
// The landing page doesn't load Supabase (the accounts library): that
// would make a fast static page wait on it. Supabase keeps a signed-in
// session in localStorage under a key like "sb-<project>-auth-token", so
// looking for that key is enough for a link's wording. It's only a hint:
// the dashboard checks properly, and shows its sign-in options if the
// session turns out to have ended.

type KeyStorage = Pick<Storage, 'length' | 'key'>

const SESSION_KEY = /^sb-.+-auth-token$/

/** True when a saved Supabase session is in `storage`. */
export function hasSavedSession(storage: KeyStorage | null): boolean {
  if (!storage) return false
  for (let index = 0; index < storage.length; index++) {
    if (SESSION_KEY.test(storage.key(index) ?? '')) return true
  }
  return false
}
