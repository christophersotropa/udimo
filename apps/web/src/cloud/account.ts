import type { SupabaseClient } from '@supabase/supabase-js'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { CloudError } from './projects.ts'

// Account settings (build 83): what's stored for you, a download of all of
// it, and deleting the account. Plain TypeScript, tested with the fake
// server (account.test.ts).

export interface StoredCounts {
  projects: number
  versions: number
}

/**
 * How many cloud projects you own and versions you saved. Projects shared
 * with you are someone else's, so `owner_id` leaves them out.
 */
export async function countStored(
  client: SupabaseClient,
  userId: string,
): Promise<StoredCounts> {
  // head: true asks only for the count, not the rows themselves.
  const [projects, versions] = await Promise.all(
    ['projects', 'project_versions'].map((table) =>
      client
        .from(table)
        .select('id', { count: 'exact', head: true })
        .eq('owner_id', userId),
    ),
  )
  const error = projects.error ?? versions.error
  if (error) throw new CloudError(`Couldn't count your data. ${error.message}`)
  return { projects: projects.count ?? 0, versions: versions.count ?? 0 }
}

/**
 * Everything about your projects as one JSON file: each project's name,
 * dates, share link token and its design, as the same project file JSON
 * Udimo opens (copy one out and save it as a .udimo.json file to open it).
 */
export async function exportProjects(
  client: SupabaseClient,
  account: { id: string; name: string },
  now: Date = new Date(),
): Promise<string> {
  const { data, error } = await client
    .from('projects')
    .select('name, created_at, updated_at, share_token, document')
    // Your own projects, not the ones shared with you.
    .eq('owner_id', account.id)
    .order('updated_at', { ascending: false })
  if (error)
    throw new CloudError(`Couldn't download your projects. ${error.message}`)
  return JSON.stringify(
    {
      format: 'udimo-account-export',
      exportedAt: now.toISOString(),
      account,
      projects: (data ?? []).map((row) => ({
        name: row.name,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        shared: row.share_token !== null,
        project: row.document,
      })),
    },
    null,
    2,
  )
}

/**
 * Deletes your account and everything stored with it, through the
 * delete-account Edge Function (supabase/functions/). It can't be undone.
 */
export async function deleteAccount(client: SupabaseClient): Promise<void> {
  const { error } = await client.functions.invoke('delete-account', {
    method: 'POST',
  })
  if (!error) return
  // The function answers { error: "..." } with a readable reason.
  if (error instanceof FunctionsHttpError) {
    const reason = await error.context
      .json()
      .then((body: unknown) =>
        body && typeof body === 'object' && 'error' in body
          ? String(body.error)
          : null,
      )
      .catch(() => null)
    if (reason) throw new CloudError(reason)
  }
  throw new CloudError(
    'Your account couldn’t be deleted. Check your connection and try again.',
  )
}
