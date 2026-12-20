// Edge Function: deletes the signed-in user's Udimo account (build 83).
//
// An Edge Function is a small program that runs on Supabase's servers, not
// in the browser. This one has to: deleting an account needs the secret key,
// which must never reach the browser. Supabase gives the function that key
// itself; it's never in this repo.
//
// withSupabase({ auth: 'user' }) only runs the handler for a request with a
// valid signed-in user's token, and handles CORS (the browser's rules for
// calling another site). The account deleted is always the caller's own,
// read from that token: nothing in the request can name someone else.
//
// Deleting the user deletes their projects (with their versions and links)
// and takes them out of projects they joined: those tables reference
// auth.users with "on delete cascade" (see supabase/migrations/). Versions
// they saved in someone else's project stay, with nobody's name on them.
//
// Deploy with: npm run functions:deploy

import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') {
      return Response.json({ error: 'Use POST.' }, { status: 405 })
    }
    // `sub` (subject) is the user's id in every Supabase sign-in token.
    const userId = ctx.jwtClaims?.sub
    if (typeof userId !== 'string') {
      return Response.json({ error: 'Sign in again.' }, { status: 401 })
    }

    const { error } = await ctx.supabaseAdmin.auth.admin.deleteUser(userId)
    if (error) {
      console.error('delete-account failed', error.message)
      return Response.json(
        { error: 'The account couldn’t be deleted. Try again later.' },
        { status: 500 },
      )
    }
    return Response.json({ deleted: true })
  }),
}
