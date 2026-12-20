import type { SupabaseClient } from '@supabase/supabase-js'
import { CloudError } from './projects.ts'

// Project members: the people, besides the owner, who can edit a cloud
// project (see the add_project_members migration). They join by opening the
// project's invite link while signed in. Plain TypeScript, tested with the
// fake server like the rest of src/cloud/.
//
// Not to be confused with a share link (sharing.ts), which lets anyone view
// a project without signing in and never lets them change it.

/** The address part that carries an invite link's token. */
export const INVITE_PARAM = 'invite'
const TOKEN = /^[0-9a-f]{32}$/

/** Someone who joined a project, as the Share dialog lists them. */
export interface ProjectMember {
  userId: string
  /** Their name from the provider they signed in with, if it gave one. */
  name: string | null
  avatarUrl: string | null
}

/** The project's invite token, or null when it has no invite link. */
export async function getInviteToken(
  client: SupabaseClient,
  projectId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from('project_invites')
    .select('token')
    .eq('project_id', projectId)
    .maybeSingle()
  if (error) throw new CloudError(`Couldn't check the link. ${error.message}`)
  return typeof data?.token === 'string' ? data.token : null
}

/**
 * Makes the project's invite link and returns its token. The database makes
 * up the token; only the project's owner is allowed to.
 */
export async function enableInvite(
  client: SupabaseClient,
  projectId: string,
): Promise<string> {
  const { data, error } = await client
    .from('project_invites')
    .insert({ project_id: projectId })
    .select('token')
    .single()
  if (error) throw new CloudError(`Couldn't make a link. ${error.message}`)
  return data.token
}

/**
 * Turns the invite link off: nobody new can join with it. People who
 * already joined stay until they're removed.
 */
export async function disableInvite(
  client: SupabaseClient,
  projectId: string,
): Promise<void> {
  const { error } = await client
    .from('project_invites')
    .delete()
    .eq('project_id', projectId)
  if (error)
    throw new CloudError(`Couldn't turn the link off. ${error.message}`)
}

/**
 * Joins the project an invite link belongs to, as the signed-in user, and
 * returns the project's id. Joining twice (or opening your own project's
 * link) is fine.
 */
export async function joinProject(
  client: SupabaseClient,
  token: string,
): Promise<string> {
  const { data, error } = await client.rpc('join_project', {
    invite_token: token,
  })
  if (error)
    throw new CloudError(`Couldn't join this project. ${error.message}`)
  if (typeof data !== 'string') {
    throw new CloudError(
      "This invite link doesn't work. It may have been turned off.",
    )
  }
  return data
}

/** The people who joined a project, the earliest first. */
export async function listMembers(
  client: SupabaseClient,
  projectId: string,
): Promise<ProjectMember[]> {
  const { data, error } = await client.rpc('get_project_members', {
    target_project_id: projectId,
  })
  if (error)
    throw new CloudError(`Couldn't load who's joined. ${error.message}`)
  const rows: unknown[] = Array.isArray(data) ? data : []
  return rows.flatMap((row) => {
    if (!isRecord(row) || typeof row.user_id !== 'string') return []
    return [
      {
        userId: row.user_id,
        name: typeof row.name === 'string' ? row.name : null,
        avatarUrl: safePicture(row.avatar_url),
      },
    ]
  })
}

/**
 * Takes someone out of a project: the owner removing an editor, or an
 * editor leaving (their own id). They can't open or save it any more.
 */
export async function removeMember(
  client: SupabaseClient,
  projectId: string,
  userId: string,
): Promise<void> {
  const { error } = await client
    .from('project_members')
    .delete()
    .eq('project_id', projectId)
    .eq('user_id', userId)
  if (error) throw new CloudError(`Couldn't remove them. ${error.message}`)
}

/**
 * The name of the message the owner sends on the project's channel
 * (cloud/presence.ts) after removing someone, so their editor finds out
 * straight away instead of at its next save.
 */
export const ACCESS_EVENT = 'access'

/**
 * A received "access" message: whose access changed. It comes from someone
 * else's browser and is only a hint: the person named asks the database
 * whether they're still in the project. null if it isn't one.
 */
export function readAccessNote(payload: unknown): { userId: string } | null {
  if (typeof payload !== 'object' || payload === null) return null
  const { userId } = payload as Record<string, unknown>
  if (typeof userId !== 'string' || userId === '' || userId.length > 64) {
    return null
  }
  return { userId }
}

/** The full invite link for a token: the editor's address on this site. */
export function inviteUrl(
  token: string,
  location: Pick<Location, 'origin' | 'pathname'>,
): string {
  return `${location.origin}${location.pathname}?${INVITE_PARAM}=${token}`
}

/** The token in an address's query (`?invite=...`), if it looks right. */
export function readInviteToken(search: string): string | null {
  const token = new URLSearchParams(search).get(INVITE_PARAM)
  return token && TOKEN.test(token) ? token : null
}

/** The same address without the invite link part. */
export function withoutInviteToken(href: string): string {
  const url = new URL(href)
  url.searchParams.delete(INVITE_PARAM)
  return url.toString()
}

/**
 * A person's picture address comes from their own account details, which
 * they can edit, so only an ordinary https address is ever shown.
 */
export function safePicture(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    return new URL(value).protocol === 'https:' ? value : null
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
