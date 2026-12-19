import type { SupabaseClient } from '@supabase/supabase-js'
import type { UiDocument } from '../model/types.ts'
import { CloudError, fromStored, toStored } from './projects.ts'

// Version history: rows of the `project_versions` table (see
// supabase/migrations/). Plain TypeScript like projects.ts, tested the same
// way (versions.test.ts). The database keeps the newest 50 per project and
// only ever shows you your own.

/** Why a version was made. */
export type VersionKind = 'manual' | 'auto' | 'before-restore' | 'restored'

export interface ProjectVersion {
  id: string
  kind: VersionKind
  createdAt: string
  thumbnail: string | null
}

const TABLE = 'project_versions'

/** A project's versions, newest first. */
export async function listVersions(
  client: SupabaseClient,
  projectId: string,
): Promise<ProjectVersion[]> {
  const { data, error } = await client
    .from(TABLE)
    .select('id, kind, created_at, thumbnail')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false })
  if (error) throw new CloudError(`Couldn't load the history. ${error.message}`)
  return (data ?? []).map((row) => ({
    id: row.id,
    kind: row.kind,
    createdAt: row.created_at,
    thumbnail: typeof row.thumbnail === 'string' ? row.thumbnail : null,
  }))
}

/** One version's document, checked like an opened project file. */
export async function loadVersion(
  client: SupabaseClient,
  id: string,
): Promise<UiDocument> {
  const { data, error } = await client
    .from(TABLE)
    .select('document')
    .eq('id', id)
    .maybeSingle()
  if (error)
    throw new CloudError(`Couldn't open this version. ${error.message}`)
  if (!data) throw new CloudError('This version no longer exists.')
  return fromStored(data.document)
}

/** Adds a version of a project. */
export async function addVersion(
  client: SupabaseClient,
  projectId: string,
  document: UiDocument,
  kind: VersionKind,
  thumbnail?: string,
): Promise<void> {
  const { error } = await client.from(TABLE).insert({
    project_id: projectId,
    kind,
    document: toStored(document),
    ...(thumbnail === undefined ? {} : { thumbnail }),
  })
  if (error) throw new CloudError(`Couldn't save a version. ${error.message}`)
}

/** How a version is described in the History dialog. */
export const VERSION_LABELS: Record<VersionKind, string> = {
  manual: 'Saved',
  auto: 'Autosaved',
  'before-restore': 'Before a restore',
  restored: 'Restored',
}
