import { robloxAccess } from '../auth/account.ts'
import {
  authorizeUrl,
  createPkce,
  exchangeCode,
  randomText,
  readCallback,
  RobloxUploadError,
  uploadImage,
  type UploadToken,
} from '../cloud/robloxUpload.ts'
import { supabase } from '../lib/supabase.ts'
import type { NodeId } from '../model/types.ts'
import { useAuthStore } from './authStore.ts'
import { useDocumentStore } from './documentStore.ts'

// Uploading an element's preview picture to Roblox (build 82): the browser
// half of cloud/robloxUpload.ts. It opens Roblox's permission window,
// keeps the 15-minute token in memory, and puts the new asset ID in the
// element's Image box.

// The Roblox app's client ID. It's public (it shows in the permission
// window's address), unlike the app's secret, which only the Edge Function
// has. Without it this copy of Udimo has no upload button.
const clientId: string =
  typeof import.meta.env.VITE_ROBLOX_UPLOAD_CLIENT_ID === 'string'
    ? import.meta.env.VITE_ROBLOX_UPLOAD_CLIENT_ID.trim()
    : ''

/** Whether this copy of Udimo is set up for uploads at all. */
export const uploadsAvailable = supabase !== null && clientId !== ''

// In memory only: gone when the page closes, never in storage.
let token: UploadToken | null = null

// Another account, or Roblox unlinked: its permission goes with it.
useAuthStore.subscribe((now, before) => {
  if (
    now.account?.id !== before.account?.id ||
    now.account?.roblox?.userId !== before.account?.roblox?.userId
  ) {
    token = null
  }
})

const CHANNEL = 'udimo-roblox-upload' // as in public/roblox-upload.html
const WINDOW_TIMEOUT = 5 * 60 * 1000

/**
 * Asks Roblox for permission in a small window and returns the token.
 * Must be called straight from a click: browsers block windows opened
 * later. So the window opens first, empty, and gets its address after.
 */
async function askPermission(signal: AbortSignal): Promise<UploadToken> {
  const popup = window.open(
    'about:blank',
    CHANNEL,
    'popup,width=520,height=720',
  )
  if (!popup) {
    throw new RobloxUploadError(
      'Your browser blocked Roblox’s window. Allow pop-ups for Udimo.',
    )
  }
  const channel = new BroadcastChannel(CHANNEL)
  try {
    const { verifier, challenge } = await createPkce()
    const state = randomText()
    // The window's answer comes back through roblox-upload.html, which
    // posts it on the channel (only pages of this site can hear it).
    const answer = new Promise<string>((resolve, reject) => {
      channel.onmessage = (event) => {
        const search: unknown = event.data?.search
        if (typeof search === 'string') resolve(search)
      }
      signal.addEventListener('abort', () =>
        reject(new RobloxUploadError('Upload cancelled.')),
      )
      setTimeout(
        () => reject(new RobloxUploadError('Roblox’s window timed out.')),
        WINDOW_TIMEOUT,
      )
    })
    popup.location.href = authorizeUrl({
      clientId,
      redirectUri: `${window.location.origin}/roblox-upload.html`,
      challenge,
      state,
    })
    const code = readCallback(await answer, state)
    return await exchangeCode(supabase!, code, verifier)
  } finally {
    channel.close()
    popup.close()
  }
}

/**
 * The preview as a PNG. Previews are kept as WebP (smaller), which Roblox
 * doesn't take, so the picture is redrawn and written out as PNG.
 */
async function toPng(dataUrl: string): Promise<Blob> {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob())
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  const png = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png'),
  )
  if (!png) throw new RobloxUploadError('The picture couldn’t be converted.')
  return png
}

/**
 * Uploads element `id`'s preview picture to the linked Roblox account and
 * sets its Image to the new asset ID (one step to undo). Call it straight
 * from a click. Throws a RobloxUploadError with a line to show.
 */
export async function uploadPreview(
  id: NodeId,
  signal: AbortSignal,
): Promise<void> {
  const access = robloxAccess(useAuthStore.getState().account, 'upload')
  if (!access.ok) throw new RobloxUploadError(access.reason)
  const doc = useDocumentStore.getState().document
  const key = doc.nodes[id]?.previewImage
  const preview = key ? doc.images?.[key] : undefined
  if (!uploadsAvailable || !preview) return

  // First, before anything slow, so the window opens within the click.
  if (!token || token.expiresAt <= Date.now()) {
    token = await askPermission(signal)
  }
  let assetId: string
  try {
    assetId = await uploadImage({
      token,
      png: await toPng(preview.dataUrl),
      fileName: preview.name,
      signal,
    })
  } catch (error) {
    if (signal.aborted) throw new RobloxUploadError('Upload cancelled.')
    token = null // a refused token isn't tried again
    throw error instanceof RobloxUploadError
      ? error
      : new RobloxUploadError('Couldn’t reach Roblox. Try again.')
  }
  // The element may have been deleted while the upload ran.
  const store = useDocumentStore.getState()
  if (!store.document.nodes[id]) return
  store.updateProps(id, { Image: `rbxassetid://${assetId}` })
}
