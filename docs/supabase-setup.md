# Accounts setup: Supabase, Roblox, GitHub and Google

Research and setup notes for build 73 (December 2026). Phase 5's decisions are in [PLAN.md](../PLAN.md).

## How sign-in works

```text
Udimo (browser) ──"Sign in with Roblox"──▶ Supabase Auth ──▶ Roblox login page
      ▲                                         │                  │
      └──────── back to Udimo, signed in ◀──────┴◀── code ─────────┘
```

Udimo never sees a password or a provider's secret. Supabase talks to Roblox, GitHub and Google using secrets kept in its own dashboard. Udimo only holds Supabase's publishable key, which is public by design: Row Level Security (RLS) rules in the database decide what each signed-in user can read and write.

Udimo runs without Supabase too. With no `.env.local` file, `src/lib/supabase.ts` gives `null` and the editor stays local only.

## What the research found

### Roblox (OAuth 2.0 / OpenID Connect)

Sources: [overview](https://create.roblox.com/docs/cloud/auth/oauth2-overview), [registration](https://create.roblox.com/docs/cloud/auth/oauth2-registration), [implementation](https://create.roblox.com/docs/cloud/auth/oauth2-develop), [reference](https://create.roblox.com/docs/cloud/auth/oauth2-reference), [discovery document](https://apis.roblox.com/oauth/.well-known/openid-configuration). Roblox labels OAuth 2.0 as beta.

- **Issuer:** `https://apis.roblox.com/oauth/`, with the trailing slash. Supabase reads the rest from the discovery document.
- **Scopes for sign-in:** `openid profile`. These give `sub` (the Roblox user ID), the display name, the username and an avatar picture URL.
- **Use `sub` as the identity.** Roblox says usernames and display names can change.
- **No email.** The email scope exists, but nothing says third-party apps get it. So the Supabase provider needs "email optional" turned on.
- **Redirect URLs:** HTTPS only, except `localhost`. There's a maximum of 10, and no wildcards. Only Supabase's callback URL needs registering, since Roblox sends people to Supabase, not to Udimo.
- **Private mode:** a new app is limited to **10 unique users** until Roblox reviews and publishes it. That's fine for building and testing.
- **Publishing needs:** an ID-verified Roblox account, a privacy policy URL, a terms of service URL, and a demo video of up to one minute showing the sign-in flow. Roblox only approves scopes the app uses today, and you can't switch an app back to private after publishing.
- **Users must be 13+** to authorize any OAuth app.
- **One category per app.** All of an app's scopes must fit one category, such as Account Linking or Creation & Productivity. Sign-in (`openid profile`) and asset upload (`asset:write`, build 82) may therefore need **two separate Roblox apps**. Build 82 checks this.
- **Tokens:** an access token lasts 15 minutes, and a refresh token 90 days, single use.

### Supabase

Sources: [custom providers](https://supabase.com/docs/guides/auth/custom-oauth-providers), [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), [API keys](https://supabase.com/docs/guides/api/api-keys), [identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking), [pricing](https://supabase.com/pricing).

- **Custom OIDC providers** are added in the dashboard and must be named `custom:something`, so ours is `custom:roblox`. The free plan allows 3.
- **Keys:**
  - The **publishable** key (`sb_publishable_...`) is safe in the browser.
  - The **secret** key (`sb_secret_...`) skips every RLS rule. It must never be in the browser, in a `VITE_` variable, or in git.
  - The old `anon` and `service_role` keys are being retired in early 2027, so Udimo uses the new keys.
- **Redirect allow list:** supports wildcards. `**` matches anything, including `/`. Vercel previews use a pattern like `https://*-<account-slug>.vercel.app/**`.
- **Free plan:** the project pauses after a week with no activity, and you unpause it from the dashboard. The limits are 50,000 monthly users and a 500 MB database, far more than a hobby project needs.
- **Linking accounts (build 80):** manual linking is in beta and has to be turned on. The docs don't say whether it works with custom providers like Roblox. Build 80 tests it.

## Setup, step by step

You do these steps yourself in each website's dashboard. None of the values you copy go into git.

### 1. Create the Supabase project

1. Sign up at [supabase.com](https://supabase.com) with GitHub, then click **New project**. Call it `udimo` and pick the free plan and a region near you.
2. Save the database password in your password manager. Udimo doesn't use it, but you'd need it to reset things.
3. Open **Project Settings > API Keys** and copy the **Project URL** and the **publishable key**. The URL is just `https://<project-ref>.supabase.co`: if what you copied ends in `/rest/v1/`, remove that part (the library adds it itself, and sign-in fails with it).
4. In `apps/web/`, copy `.env.example` to `.env.local`, then paste the URL and the publishable key in.

### 2. Redirect URLs

In **Authentication > URL Configuration**:

- **Site URL:** your production Vercel URL.
- **Redirect URLs:** add
  - `http://localhost:5173/**` (the Vite dev server)
  - `https://udimo-*.vercel.app/**` (preview deployments, whose addresses change with each branch)
  - `https://udimo-udsl.vercel.app/**` (production)

### 3. GitHub

1. On GitHub, go to **Settings > Developer settings > OAuth Apps > New OAuth App**.
2. Set the homepage to your production URL.
3. Set the callback URL to the one Supabase shows under **Authentication > Sign In / Providers > GitHub**. It looks like `https://<project-ref>.supabase.co/auth/v1/callback`.
4. Paste the client ID and secret into Supabase's GitHub provider and turn it on.

### 4. Google

1. In [Google Cloud Console](https://console.cloud.google.com), create a project.
2. Under **Google Auth Platform**, set up the consent screen (app name Udimo, your support email, the `email` and `profile` scopes).
3. Create an **OAuth client ID** of type "Web application", with Supabase's callback URL as an authorized redirect URI.
4. Paste the client ID and secret into Supabase's Google provider and turn it on.

### 5. Roblox

1. Open the [Creator Dashboard > OAuth 2.0 Apps](https://create.roblox.com/dashboard/credentials?activeTab=OAuthTab) and create an app called Udimo. Registering one needs an ID-verified account.
2. Copy the **client ID** and **secret** straight away. Roblox only shows the secret once.
3. Add the redirect URL: the callback URL Supabase shows when you add the custom provider (next step).
4. Choose the scopes `openid` and `profile`, nothing else.
5. In Supabase, go to **Authentication > Sign In / Providers > Custom Providers > New Provider**, choose **Auto-discovery (OIDC)**, and enter:
   - Identifier: `custom:roblox`
   - Issuer: `https://apis.roblox.com/oauth/`
   - Client ID and secret: from step 2
   - Scopes: `openid profile`
   - Email optional: **on**
6. Leave the app in private mode. Publishing waits for the privacy policy (build 74) and terms.
7. For linking (build 80): in Supabase, go to **Authentication > Sign In / Providers** and turn on **Allow manual linking**. This lets a GitHub or Google account add a Roblox account in Account settings.

Supabase's public settings (`/auth/v1/settings`) don't list custom providers, so the editor always offers Roblox sign-in. If Roblox isn't set up in a copy of Udimo, its button leads to an error page.

### 6. Vercel

In the Vercel project, go to **Settings > Environment Variables** and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for Production and Preview. Vercel warns that `VITE_` values reach the browser: that's expected for these two (choose **Config**, keep the prefix). It would matter for a secret key, which never goes here. Without them, deployed builds just run local only.

## Database changes (migrations)

The database's tables and security rules live in `supabase/migrations/` as SQL files, one per change, named with the time they were made so they always run in order. They're applied with the Supabase CLI, installed as a dev dependency (`npx supabase ...`).

One-time setup, from the repo root:

1. `npx supabase login` opens the browser to give the CLI access to your Supabase account. Its token is kept outside the repo.
2. `npx supabase link --project-ref <project-ref>`. The project ref is the `<project-ref>` part of your project URL. It asks for the database password from step 1 of the setup; the link is stored in `supabase/.temp/`, which is git-ignored.

Then, whenever a build adds a migration:

- `npm run db:push` applies any migrations your Supabase project doesn't have yet. It lists them and asks before changing anything. (It runs `supabase db push --remote`: since CLI v3, plain `db push` targets a local Docker copy of Supabase, which Udimo doesn't use.)
- To make a new one: `npx supabase migration new <what_it_does>`, then write the SQL in the file it creates.

Never edit a migration that has already been pushed: add a new one that changes things instead, the same way you'd add a commit rather than rewrite history.

## Edge Functions

Some things need Supabase's secret key, so they can't run in the browser. They run as Edge Functions instead: small programs in `supabase/functions/` that run on Supabase's servers, where the key is provided to them automatically. Nothing secret is in this repo.

- `delete-account` deletes the signed-in user's account (Account settings). It only ever deletes the caller's own account, read from their sign-in token.
- `asset-thumbnails` looks up the pictures for Roblox image IDs on the canvas (build 81). The browser can't ask Roblox's thumbnail API itself. Only accounts with a linked Roblox account can call it. See `docs/images-by-asset-id.md`.
- `roblox-upload-token` gets a 15-minute Roblox token for uploading a picture (build 82). It swaps the one-time code from Roblox's permission window for the token, which needs the Roblox app's secret. It stores nothing. See `docs/upload-images-to-roblox.md`.

Setting up uploads (once):

1. In the Roblox OAuth app (the Udimo one, or a second one if the asset scopes need their own category), add the scopes `asset:read` and `asset:write` beside `openid`.
2. Add two redirect URLs to that app: `http://localhost:5173/roblox-upload.html` and the live site's `/roblox-upload.html`.
3. Give the function the app's ID and secret: `npx supabase secrets set ROBLOX_UPLOAD_CLIENT_ID=... ROBLOX_UPLOAD_CLIENT_SECRET=...`. Type the secret in your own terminal; never put it in a file in this repo.
4. Put the same client ID in `apps/web/.env.local` and in Vercel as `VITE_ROBLOX_UPLOAD_CLIENT_ID`. The client ID is public; the secret is not.

Deploy after changing a function (and once after cloning, to set it up), from the repo root:

- `npm run functions:deploy` uploads all three functions to the linked project. It bundles on Supabase's side (`--use-api`), so Docker isn't needed.

## Open questions, checked in later builds

- Does Roblox ever return an email to third-party apps? Assume not. (Build 74)
- Can sign-in and asset upload share one Roblox app, or are two needed? Build 82 works either way; the Creator Dashboard's scope list answers it.
- Does Supabase's manual identity linking work with `custom:roblox`? Build 80 uses it; confirm when testing linking.
- Terms of service: Roblox requires a URL before publishing. Write it alongside the privacy policy.
