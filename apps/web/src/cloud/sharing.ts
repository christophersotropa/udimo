import type { SupabaseClient } from '@supabase/supabase-js'
import type { UiDocument } from '../model/types.ts'
import { CloudError, fromStored } from './projects.ts'

// Share links: a read-only link to a cloud project (see the add_share_links
// migration). Plain TypeScript, tested with the fake server like the rest of
// src/cloud/.

/** The address part that carries a share link's token. */
export const SHARE_PARAM = 'share'
const TOKEN = /^[0-9a-f]{32}$/

/** The project's share token, or null when it isn't shared. */
export async function getShareToken(
  client: SupabaseClient,
  projectId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from('projects')
    .select('share_token')
    .eq('id', projectId)
    .maybeSingle()
  if (error) throw new CloudError(`Couldn't check sharing. ${error.message}`)
  return typeof data?.share_token === 'string' ? data.share_token : null
}

/** Turns the link on (or keeps it on) and returns its token. */
export async function enableShare(
  client: SupabaseClient,
  projectId: string,
): Promise<string> {
  const { data, error } = await client.rpc('enable_project_share', {
    target_project_id: projectId,
  })
  if (error) throw new CloudError(`Couldn't make a link. ${error.message}`)
  if (typeof data !== 'string') {
    throw new CloudError("Couldn't make a link. This project wasn't found.")
  }
  return data
}

/** Turns the link off: the old link stops working for good. */
export async function disableShare(
  client: SupabaseClient,
  projectId: string,
): Promise<void> {
  const { error } = await client
    .from('projects')
    .update({ share_token: null })
    .eq('id', projectId)
  if (error)
    throw new CloudError(`Couldn't turn the link off. ${error.message}`)
}

/** A shared project, by its token: works signed in or not. */
export async function loadSharedProject(
  client: SupabaseClient,
  token: string,
): Promise<{ name: string; document: UiDocument }> {
  const { data, error } = await client.rpc('get_shared_project', { token })
  if (error) throw new CloudError(`Couldn't open this link. ${error.message}`)
  const row: unknown = Array.isArray(data) ? data[0] : null
  if (!row || typeof row !== 'object' || !('document' in row)) {
    throw new CloudError("This link doesn't work. It may have been turned off.")
  }
  const name = 'name' in row && typeof row.name === 'string' ? row.name : ''
  return { name, document: fromStored(row.document) }
}

/** The full link for a token, on this same site. */
export function shareUrl(
  token: string,
  location: Pick<Location, 'origin' | 'pathname'>,
): string {
  return `${location.origin}${location.pathname}?${SHARE_PARAM}=${token}`
}

/** The token in an address's query (`?share=...`), if it looks right. */
export function readShareToken(search: string): string | null {
  const token = new URLSearchParams(search).get(SHARE_PARAM)
  return token && TOKEN.test(token) ? token : null
}

/** The same address without the share link part. */
export function withoutShareToken(href: string): string {
  const url = new URL(href)
  url.searchParams.delete(SHARE_PARAM)
  return url.toString()
}
