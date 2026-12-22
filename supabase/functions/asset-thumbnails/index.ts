// Edge Function: looks up pictures for Roblox image IDs (build 81).
//
// Roblox's thumbnail API (thumbnails.roblox.com/v1/assets) gives the picture
// for an image ID, but it doesn't let other websites read its answers (no
// CORS header), so the editor can't ask it directly. This function asks for
// it and passes the answer on. The answer is a picture address on Roblox's
// CDN, which the browser loads itself: no picture passes through here.
//
// Rules from Roblox's Terms (3.7, see docs/images-by-asset-id.md):
// - It calls the API the documented way (no sign-in needed) and names
//   itself honestly in User-Agent.
// - It isn't an open door to Roblox's API for anyone else: only signed-in
//   users with a linked Roblox account can call it, it only ever asks for
//   thumbnails, and nothing in the request can choose the address it
//   fetches (that would let it be used to reach any site).
// - It keeps no record of what was looked up.
//
// Deploy with: npm run functions:deploy

import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'

const ROBLOX_PROVIDER = 'custom:roblox' // as in apps/web/src/auth/account.ts
const MAX_IDS = 50 // as in apps/web/src/cloud/assetThumbnails.ts
const SIZE = '700x700' // one of Roblox's fixed sizes; the shape is kept

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') {
      return Response.json({ error: 'Use POST.' }, { status: 405 })
    }
    const userId = ctx.jwtClaims?.sub
    if (typeof userId !== 'string') {
      return Response.json({ error: 'Sign in again.' }, { status: 401 })
    }

    // { ids: ["123", ...] }: only digits, so nothing else reaches the
    // address below.
    const body = await req.json().catch(() => null)
    const ids: unknown = body?.ids
    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length > MAX_IDS ||
      !ids.every((id) => typeof id === 'string' && /^\d{1,20}$/.test(id))
    ) {
      return Response.json(
        { error: `Send 1 to ${MAX_IDS} image IDs.` },
        { status: 400 },
      )
    }

    // A linked Roblox account, checked here as well as in the editor: the
    // editor's check could be skipped by a tampered browser.
    const { data, error } =
      await ctx.supabaseAdmin.auth.admin.getUserById(userId)
    if (error || !data.user) {
      return Response.json({ error: 'Sign in again.' }, { status: 401 })
    }
    const linked = data.user.identities?.some(
      (identity) => identity.provider === ROBLOX_PROVIDER,
    )
    if (!linked) {
      return Response.json(
        { error: 'Link a Roblox account in Account settings to use this.' },
        { status: 403 },
      )
    }

    const url = new URL('https://thumbnails.roblox.com/v1/assets')
    url.searchParams.set('assetIds', [...new Set(ids)].join(','))
    url.searchParams.set('size', SIZE)
    url.searchParams.set('format', 'Png')
    url.searchParams.set('isCircular', 'false')
    const reply = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Udimo/1.0 (Roblox UI editor; asset-thumbnails)',
      },
      signal: AbortSignal.timeout(8000),
    }).catch(() => null)
    if (!reply?.ok) {
      return Response.json(
        { error: 'Roblox didn’t answer. Try again later.' },
        { status: 502 },
      )
    }

    // Passed on as Roblox sends it, with only the three fields the editor
    // reads. The editor checks every address before using it.
    const json = await reply.json().catch(() => null)
    const items: unknown[] = Array.isArray(json?.data) ? json.data : []
    return Response.json({
      data: items.flatMap((item) => {
        if (!item || typeof item !== 'object') return []
        const { targetId, state, imageUrl } = item as Record<string, unknown>
        return [
          {
            targetId: String(targetId),
            state: String(state),
            imageUrl: typeof imageUrl === 'string' ? imageUrl : null,
          },
        ]
      }),
    })
  }),
}
