import type { SupabaseClient } from '@supabase/supabase-js'
import {
  ProjectFileError,
  parseProject,
  serializeProject,
} from '../model/project.ts'
import type { UiDocument } from '../model/types.ts'

// Cloud projects: saving, opening, listing and deleting rows of the
// `projects` table (supabase/migrations/). Plain TypeScript, no React. Each
// function is handed the Supabase client, so tests can give it one that
// talks to a fake server (projects.test.ts).
//
// Who can see what is decided by the database, not here: its Row Level
// Security rules only ever show a signed-in user their own projects and the
// ones they've joined as an editor (cloud/members.ts). The owner is filled
// in by the database too.

/** A project in the list: enough to show it, without its document. */
export interface CloudProjectSummary {
  id: string
  name: string
  /** When it last changed, as the database wrote it (an ISO date string). */
  updatedAt: string
  /** Whose project it is: you, or someone who invited you to edit it. */
  ownerId: string
}

/** A project in the Open dialog: its summary and its picture. */
export interface CloudProjectListItem extends CloudProjectSummary {
  /** A small picture of the design (a data URL), or null if none yet. */
  thumbnail: string | null
}

export interface CloudProject extends CloudProjectSummary {
  document: UiDocument
}

/** Something went wrong talking to the cloud; the message is readable. */
export class CloudError extends Error {}

/**
 * The project can't be found: it was deleted, or you were removed from it.
 * (The database doesn't say which: rows you may not see simply aren't there.)
 */
export class ProjectGoneError extends CloudError {}

/**
 * The result of saving over an existing project. "conflict" means it changed
 * somewhere else (another tab, another computer) since it was opened here,
 * or it was deleted, so nothing was overwritten.
 */
export type SaveResult =
  { status: 'saved'; project: CloudProjectSummary } | { status: 'conflict' }

const TABLE = 'projects'
const SUMMARY_COLUMNS = 'id, name, updated_at, owner_id'
export const MAX_NAME_LENGTH = 100 // the table allows 1 to 100 characters

/**
 * Your projects and the ones shared with you, with their pictures, the most
 * recently changed first.
 */
export async function listProjects(
  client: SupabaseClient,
): Promise<CloudProjectListItem[]> {
  const { data, error } = await client
    .from(TABLE)
    .select(`${SUMMARY_COLUMNS}, thumbnail`)
    .order('updated_at', { ascending: false })
  if (error) throw cloudError('load your projects', error)
  return (data ?? []).map((row) => ({
    ...toSummary(row),
    thumbnail: typeof row.thumbnail === 'string' ? row.thumbnail : null,
  }))
}

/** One project, with its document checked like an opened project file. */
export async function loadProject(
  client: SupabaseClient,
  id: string,
): Promise<CloudProject> {
  const { data, error } = await client
    .from(TABLE)
    .select(`${SUMMARY_COLUMNS}, document`)
    .eq('id', id)
    .maybeSingle()
  if (error) throw cloudError('open this project', error)
  if (!data) throw new ProjectGoneError('This project no longer exists.')
  return { ...toSummary(data), document: fromStored(data.document) }
}

/**
 * Saves a document as a new cloud project, named after its ScreenGui, with
 * a picture of it if one is given.
 */
export async function createProject(
  client: SupabaseClient,
  document: UiDocument,
  thumbnail?: string,
): Promise<CloudProjectSummary> {
  const { data, error } = await client
    .from(TABLE)
    .insert(toRow(document, thumbnail))
    .select(SUMMARY_COLUMNS)
    .single()
  if (error) throw cloudError('save this project', error)
  return toSummary(data)
}

/**
 * Saves over an existing project, but only if it hasn't changed since
 * `expectedUpdatedAt` (when this tab last opened or saved it). The database
 * only updates a row matching both the id and that time, so two tabs can't
 * silently overwrite each other's work. Without a `thumbnail`, the picture
 * already saved is kept.
 */
export async function saveProject(
  client: SupabaseClient,
  id: string,
  document: UiDocument,
  expectedUpdatedAt: string,
  thumbnail?: string,
): Promise<SaveResult> {
  const { data, error } = await client
    .from(TABLE)
    .update(toRow(document, thumbnail))
    .eq('id', id)
    .eq('updated_at', expectedUpdatedAt)
    .select(SUMMARY_COLUMNS)
  if (error) throw cloudError('save this project', error)
  const [row] = data ?? []
  return row
    ? { status: 'saved', project: toSummary(row) }
    : { status: 'conflict' }
}

export async function deleteProject(
  client: SupabaseClient,
  id: string,
): Promise<void> {
  const { error } = await client.from(TABLE).delete().eq('id', id)
  if (error) throw cloudError('delete this project', error)
}

// The columns a save writes. The picture only when there's a new one, so
// leaving it out keeps the old one.
function toRow(document: UiDocument, thumbnail?: string) {
  return {
    name: projectName(document),
    document: toStored(document),
    ...(thumbnail === undefined ? {} : { thumbnail }),
  }
}

/** A project's name: its ScreenGui's name, cut to fit the table. */
export function projectName(document: UiDocument): string {
  const name = document.nodes[document.rootId]?.name.trim() ?? ''
  return name === '' ? 'ScreenGui' : name.slice(0, MAX_NAME_LENGTH)
}

/** The document as stored: the same JSON as a .udimo.json project file. */
export function toStored(document: UiDocument): unknown {
  return JSON.parse(serializeProject(document))
}

/** A stored document, checked (and upgraded) by the project file reader. */
export function fromStored(stored: unknown): UiDocument {
  try {
    return parseProject(JSON.stringify(stored))
  } catch (error) {
    const reason =
      error instanceof ProjectFileError
        ? error.message
        : 'It could not be read.'
    throw new CloudError(`This project couldn't be opened. ${reason}`)
  }
}

interface SummaryRow {
  id: string
  name: string
  updated_at: string
  owner_id: string
}

function toSummary(row: SummaryRow): CloudProjectSummary {
  return {
    id: row.id,
    name: row.name,
    updatedAt: row.updated_at,
    ownerId: row.owner_id,
  }
}

// Postgres error codes worth putting in plain words.
const NOT_ALLOWED = '42501' // a Row Level Security rule said no
const CHECK_FAILED = '23514' // a check on the table (name length, size)

function cloudError(
  doing: string,
  error: { message: string; code?: string },
): CloudError {
  if (error.code === NOT_ALLOWED) {
    return new CloudError(`Couldn't ${doing}. Try signing in again.`)
  }
  if (error.code === CHECK_FAILED) {
    return new CloudError(
      `Couldn't ${doing}. It may be too big (the limit is 5 MB, mostly preview pictures).`,
    )
  }
  return new CloudError(`Couldn't ${doing}. ${error.message}`)
}
