// Edge Function: looks up the picture URLs for Roblox asset IDs (build 81).
//
// The editor can't ask Roblox itself: thumbnails.roblox.com sends no CORS
// header, so browsers refuse to read its answer (docs/roblox-asset-images.md).
// This function makes that one call from the server instead and hands back
// { urls: { "123": "https://tr.rbxcdn.com/..." | null } }. The pictures
// themselves load straight from Roblox's CDN, which does allow browsers.
//
// No sign-in is required (previews work for guests), so unlike delete-account
// this handles CORS by hand instead of using withSupabase. It's safe to leave
// open: it only ever calls this one read-only Roblox endpoint, every ID must
// be digits, and a request is capped at 100 IDs.
//
// Deploy with: npm run functions:deploy

import '@supabase/functions-js/edge-runtime.d.ts'

// The browser sends a "preflight" OPTIONS request first, asking permission to
// POST with these headers (supabase-js adds authorization and apikey).
const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers':
    'authorization, x-client-info, apikey, content-type',
}

const MAX_IDS = 100

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return Response.json(body, {
    status,
    headers: { ...CORS_HEADERS, ...extra },
  })
}

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS })
    }
    if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)

    let ids: unknown
    try {
      ids = (await req.json())?.ids
    } catch {
      return json({ error: 'Send JSON like { "ids": ["123"] }.' }, 400)
    }
    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length > MAX_IDS ||
      !ids.every((id) => typeof id === 'string' && /^\d{1,20}$/.test(id))
    ) {
      return json({ error: `Send 1–${MAX_IDS} asset ids, digits only.` }, 400)
    }
    const unique = [...new Set(ids as string[])]

    const lookup = await fetch(
      'https://thumbnails.roblox.com/v1/assets' +
        `?assetIds=${unique.join(',')}&size=420x420&format=Png`,
    )
    if (!lookup.ok) {
      console.error('thumbnails lookup failed', lookup.status)
      return json({ error: 'Roblox didn’t answer. Try again later.' }, 502)
    }
    const result = (await lookup.json()) as {
      data?: { targetId: number; state: string; imageUrl?: string }[]
    }

    // null means "no picture" (bad id, moderated, or still processing) —
    // Roblox returns a placeholder URL for those, which we don't pass on.
    const urls: Record<string, string | null> = {}
    for (const id of unique) urls[id] = null
    for (const item of result.data ?? []) {
      if (item.state === 'Completed' && item.imageUrl) {
        urls[String(item.targetId)] = item.imageUrl
      }
    }

    // Answers may be cached for a day (by the browser or anything between):
    // the same ids map to the same long-lived CDN URLs.
    return json({ urls }, 200, { 'cache-control': 'public, max-age=86400' })
  },
}
