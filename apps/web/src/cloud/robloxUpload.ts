import type { SupabaseClient } from '@supabase/supabase-js'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { CloudError } from './projects.ts'

// Uploading a picture to the user's own Roblox account (build 82). See
// docs/upload-images-to-roblox.md for the research behind this.
//
// 1. Roblox asks the user for permission in a small window (OAuth). It
//    sends back a one-time code.
// 2. The roblox-upload-token Edge Function swaps the code for an access
//    token that works for 15 minutes. Only that step needs the server: it
//    uses the Roblox app's secret.
// 3. The browser sends the picture straight to Roblox with that token and
//    waits for the new asset ID.
//
// Nothing is stored: the token lives in memory until it runs out.
//
// Plain TypeScript, tested in robloxUpload.test.ts.

export class RobloxUploadError extends CloudError {}

/** What the user is asked to allow: who they are, and uploading assets. */
export const UPLOAD_SCOPES = 'openid asset:read asset:write'

const AUTHORIZE_URL = 'https://apis.roblox.com/oauth/v1/authorize'
const ASSETS_URL = 'https://apis.roblox.com/assets/v1'

/**
 * PKCE: a random secret (`verifier`) made for this one request, and its
 * fingerprint (`challenge`). Roblox gets the fingerprint first and the
 * secret later, so a code stolen on the way back is useless to anyone else.
 */
export async function createPkce(): Promise<{
  verifier: string
  challenge: string
}> {
  const verifier = randomText()
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  )
  return { verifier, challenge: base64Url(new Uint8Array(hash)) }
}

/** Random text for PKCE and for `state`. */
export function randomText(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)))
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
}

/** The address of Roblox's permission page for this request. */
export function authorizeUrl(request: {
  clientId: string
  redirectUri: string
  challenge: string
  /** Random text that must come back unchanged (see readCallback). */
  state: string
}): string {
  const url = new URL(AUTHORIZE_URL)
  url.searchParams.set('client_id', request.clientId)
  url.searchParams.set('redirect_uri', request.redirectUri)
  url.searchParams.set('scope', UPLOAD_SCOPES)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('code_challenge', request.challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('state', request.state)
  return url.href
}

/**
 * Reads what Roblox sent back in the address (`?code=...&state=...`).
 * `state` must be the text we sent: otherwise the answer belongs to some
 * other request (or someone is trying to slip in their own code).
 */
export function readCallback(search: string, state: string): string {
  const params = new URLSearchParams(search)
  if (params.get('error') === 'access_denied') {
    throw new RobloxUploadError('Upload cancelled.')
  }
  const code = params.get('code')
  if (!code || params.get('state') !== state) {
    const reason = params.get('error_description') ?? params.get('error')
    throw new RobloxUploadError(
      reason
        ? `Roblox didn’t give permission: ${reason}`
        : 'Roblox didn’t give permission. Try again.',
    )
  }
  return code
}

/** Permission to upload as Roblox user `userId`, until `expiresAt`. */
export interface UploadToken {
  accessToken: string
  userId: string
  /** Milliseconds, like Date.now(). */
  expiresAt: number
}

/** Swaps Roblox's one-time code for a token, through the Edge Function. */
export async function exchangeCode(
  client: SupabaseClient,
  code: string,
  verifier: string,
  now = Date.now(),
): Promise<UploadToken> {
  const { data, error } = await client.functions.invoke('roblox-upload-token', {
    method: 'POST',
    body: { code, verifier },
  })
  if (error) {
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
      if (reason) throw new RobloxUploadError(reason)
    }
    throw new RobloxUploadError('Couldn’t get permission from Roblox.')
  }
  const { accessToken, userId, expiresIn } = (data ?? {}) as Record<
    string,
    unknown
  >
  if (
    typeof accessToken !== 'string' ||
    typeof userId !== 'string' ||
    typeof expiresIn !== 'number'
  ) {
    throw new RobloxUploadError('Couldn’t get permission from Roblox.')
  }
  // A minute early, so a token never runs out halfway through an upload.
  return { accessToken, userId, expiresAt: now + (expiresIn - 60) * 1000 }
}

/** The asset's name on Roblox: the file's name without ".png", 50 at most. */
export function displayNameFor(fileName: string): string {
  const name = fileName.replace(/\.[a-z0-9]+$/i, '').trim()
  return (name || 'Image').slice(0, 50)
}

export interface UploadOptions {
  token: UploadToken
  /** The picture as a PNG (Roblox takes PNG, JPEG, BMP and TGA). */
  png: Blob
  fileName: string
  /** For tests: stands in for the browser's fetch. */
  fetch?: typeof fetch
  /** For tests: waits between progress checks (milliseconds). */
  wait?: (ms: number) => Promise<void>
  signal?: AbortSignal
}

const POLL_EVERY = 1500
const POLL_TRIES = 40 // a minute in all

/**
 * Uploads the picture as an Image asset owned by the token's user and
 * returns its new asset ID. Roblox answers with an "operation" to check
 * on until it's done. Every upload is reviewed by Roblox's moderation.
 */
export async function uploadImage({
  token,
  png,
  fileName,
  fetch: send = fetch,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  signal,
}: UploadOptions): Promise<string> {
  const headers = { Authorization: `Bearer ${token.accessToken}` }
  const form = new FormData()
  form.set(
    'request',
    JSON.stringify({
      // Image, not Decal: a Decal's ID doesn't work in ImageLabel.Image.
      assetType: 'Image',
      displayName: displayNameFor(fileName),
      description: 'Uploaded with Udimo',
      creationContext: { creator: { userId: token.userId } },
    }),
  )
  form.set('fileContent', png, 'image.png')

  let operation = await readJson(
    await send(`${ASSETS_URL}/assets`, {
      method: 'POST',
      headers,
      body: form, // the browser adds the multipart Content-Type itself
      signal,
    }),
  )
  for (let tries = 0; ; tries += 1) {
    const done = readOperation(operation)
    if (done) return done
    const path = operation.path ?? `operations/${operation.operationId}`
    if (tries >= POLL_TRIES || !/^operations\/[\w-]+$/.test(String(path))) {
      throw new RobloxUploadError(
        'Roblox is taking a long time. Check your Roblox inventory later.',
      )
    }
    await wait(POLL_EVERY)
    signal?.throwIfAborted()
    operation = await readJson(
      await send(`${ASSETS_URL}/${path}`, { headers, signal }),
    )
  }
}

type Json = Record<string, unknown>

/** The asset ID once the operation is done, else null. */
function readOperation(operation: Json): string | null {
  if (operation.done !== true) return null
  const failure = operation.error as Json | undefined
  if (failure) {
    throw new RobloxUploadError(
      `Roblox refused the upload: ${String(failure.message ?? 'no reason given')}`,
    )
  }
  const asset = (operation.response ?? {}) as Json
  const moderation = (asset.moderationResult ?? {}) as Json
  if (moderation.moderationState === 'Rejected') {
    throw new RobloxUploadError('Roblox’s moderation rejected this picture.')
  }
  const id = String(asset.assetId ?? '')
  if (!/^\d+$/.test(id)) {
    throw new RobloxUploadError('Roblox didn’t return an asset ID.')
  }
  return id
}

async function readJson(reply: Response): Promise<Json> {
  const body = (await reply.json().catch(() => null)) as Json | null
  if (reply.ok && body) return body
  // Roblox explains errors as { message } or { errors: [{ message }] }.
  const errors = body?.errors
  const reason =
    body?.message ??
    (Array.isArray(errors) ? (errors[0] as Json | undefined)?.message : null)
  if (reply.status === 401) {
    throw new RobloxUploadError('Roblox’s permission ran out. Try again.')
  }
  throw new RobloxUploadError(
    reason
      ? `Roblox refused the upload: ${String(reason)}`
      : `Roblox refused the upload (error ${reply.status}).`,
  )
}
