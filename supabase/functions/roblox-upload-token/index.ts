// Edge Function: gets a short-lived Roblox token for uploading a picture
// (build 82, see docs/upload-images-to-roblox.md).
//
// Roblox's permission window sends the editor a one-time code. Swapping it
// for a token needs the Roblox app's secret, which must never reach the
// browser, so the swap happens here. The secret is a Supabase secret
// (ROBLOX_UPLOAD_CLIENT_SECRET, set with `supabase secrets set`), never in
// this repo.
//
// What it gives back is only the access token, which works for about 15
// minutes. Roblox also sends a refresh token that lasts 90 days: that one
// is dropped here, and nothing is stored or logged. The editor then sends
// the picture straight to Roblox itself.
//
// Only signed-in users with a linked Roblox account can call it, and the
// Roblox account that gave permission must be that linked one.
//
// Deploy with: npm run functions:deploy

import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'

const ROBLOX_PROVIDER = 'custom:roblox' // as in apps/web/src/auth/account.ts
const TOKEN_URL = 'https://apis.roblox.com/oauth/v1/token'
const USERINFO_URL = 'https://apis.roblox.com/oauth/v1/userinfo'
const USER_AGENT = 'Udimo/1.0 (Roblox UI editor; roblox-upload-token)'

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') {
      return Response.json({ error: 'Use POST.' }, { status: 405 })
    }
    const userId = ctx.jwtClaims?.sub
    if (typeof userId !== 'string') {
      return Response.json({ error: 'Sign in again.' }, { status: 401 })
    }
    const clientId = Deno.env.get('ROBLOX_UPLOAD_CLIENT_ID')
    const clientSecret = Deno.env.get('ROBLOX_UPLOAD_CLIENT_SECRET')
    if (!clientId || !clientSecret) {
      return Response.json(
        { error: 'Uploading to Roblox isn’t set up here.' },
        { status: 503 },
      )
    }

    const body = await req.json().catch(() => null)
    const code: unknown = body?.code
    const verifier: unknown = body?.verifier
    if (
      typeof code !== 'string' ||
      typeof verifier !== 'string' ||
      code.length > 2000 ||
      !/^[\w-]{43,128}$/.test(verifier)
    ) {
      return Response.json({ error: 'Try again.' }, { status: 400 })
    }

    // The Roblox account linked to this Udimo account.
    const { data, error } =
      await ctx.supabaseAdmin.auth.admin.getUserById(userId)
    if (error || !data.user) {
      return Response.json({ error: 'Sign in again.' }, { status: 401 })
    }
    const identity = data.user.identities?.find(
      (each) => each.provider === ROBLOX_PROVIDER,
    )
    const linkedId = identity?.identity_data?.sub ?? identity?.id
    if (!identity || typeof linkedId !== 'string') {
      return Response.json(
        { error: 'Link a Roblox account in Account settings to use this.' },
        { status: 403 },
      )
    }

    // The swap. The address is fixed: nothing in the request chooses it.
    const reply = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        client_id: clientId,
        client_secret: clientSecret,
      }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => null)
    const token = reply?.ok ? await reply.json().catch(() => null) : null
    const accessToken: unknown = token?.access_token
    const expiresIn: unknown = token?.expires_in
    if (typeof accessToken !== 'string' || typeof expiresIn !== 'number') {
      // The status only: Roblox's answer could hold details of the code.
      console.error('roblox token swap failed', reply?.status ?? 'no answer')
      return Response.json(
        { error: 'Roblox didn’t give permission. Try again.' },
        { status: 502 },
      )
    }

    // Whose token is it? It must be the linked account's, so a picture
    // never lands on a Roblox account the editor doesn't show.
    const who = await fetch(USERINFO_URL, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      signal: AbortSignal.timeout(8000),
    })
      .then((answer) => (answer.ok ? answer.json() : null))
      .catch(() => null)
    const robloxId: unknown = who?.sub
    if (typeof robloxId !== 'string') {
      return Response.json(
        { error: 'Roblox didn’t say whose account this is. Try again.' },
        { status: 502 },
      )
    }
    if (robloxId !== linkedId) {
      return Response.json(
        { error: 'That isn’t the Roblox account linked to Udimo.' },
        { status: 403 },
      )
    }

    return Response.json(
      { accessToken, expiresIn, userId: robloxId },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }),
}
