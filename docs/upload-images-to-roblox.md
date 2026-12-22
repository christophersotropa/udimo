# Uploading pictures to Roblox (build 82 research)

Goal: an image element with a preview picture (build 46) gets an "Upload to Roblox" button. The picture goes to the user's own Roblox account, and the new asset ID lands in the element's Image box.

Checked on 2026-12-22. Roblox marks the Assets API and its OAuth support as Beta.

## The upload API

- `POST https://apis.roblox.com/assets/v1/assets`, sent as a form (`multipart/form-data`) with two fields:
  - `request`: JSON text with `assetType`, `displayName`, `description` and `creationContext.creator.userId`.
  - `fileContent`: the file, with its content type.
- **Asset type `Image`, not `Decal`.** Roblox's reference says: "A `Decal` upload returns a decal ID, which doesn't load when a script sets it on a texture property." An `Image` upload gives the ID that `ImageLabel.Image` wants.
- Formats: PNG, JPEG, BMP, TGA. Under 8000×8000 pixels and 20 MB. Preview pictures are PNG, JPG or BMP, so they all fit.
- No Robux fee and no monthly quota is listed for images.
- The answer is an "operation": `{ path: "operations/{id}" }`. Poll `GET /assets/v1/operations/{id}` until `done` is true. Then `response.assetId` is the new ID, and `response.moderationResult.moderationState` says `Reviewing`, `Approved` or rejected.
- Every upload goes through Roblox's moderation. Until it's approved, the thumbnail lookup (build 81) reports "pending", which the canvas already retries. The preview picture keeps showing in the meantime.
- A `403` that lists `IdVerification` means the user's Roblox account must do that step on Roblox first. The editor should pass that message on.

## Permission: OAuth scopes

A scope is one permission an app asks the user for. Sign-in uses `openid profile`. Uploading needs `asset:write`; Roblox's guide says to register `asset:read` with it.

- Roblox access tokens last **15 minutes**. Refresh tokens last 90 days and work once each.
- Getting a token from the sign-in code needs the app's **client secret**. Roblox documents no secretless exchange (its discovery document lists only `client_secret_post` and `client_secret_basic`). So that step must run on the server, in an Edge Function.
- **Supabase can't help here.** Its docs: "Provider tokens are intentionally not stored in your project's database" and "Supabase Auth does not manage refreshing the provider token". The Roblox token from signing in to Udimo is gone after sign-in, and it only has `openid profile` anyway.
- `apis.roblox.com` **does allow browsers** (tested: the preflight for `POST /assets/v1/assets` answers with `access-control-allow-origin` and allows the `Authorization` header). So once the browser holds an access token, it can upload straight to Roblox. The picture never passes through Udimo's server.

## One Roblox app or two?

Roblox: "The set of scopes for an app must fall under a single app category." The docs don't say which category holds the asset scopes, or whether `openid profile` can sit beside them. **Only the Creator Dashboard shows this**: edit the Udimo app, look at the scope list for its category.

Either way, changing an app's scopes makes every user authorize again.

## Proposed design: ask at upload time, store nothing

1. The user clicks **Upload to Roblox** on a preview picture. Needs a linked Roblox account (`robloxAccess`), like build 81.
2. A small window opens Roblox's consent page, asking for `openid asset:read asset:write`. PKCE protects the round trip (the same safety step sign-in uses).
3. Roblox sends the window back to Udimo with a one-time code. A new Edge Function, `roblox-upload-token`, swaps the code for an access token using the client secret (a Supabase secret, never in the repo) and returns **only the 15-minute access token** and the Roblox user ID it belongs to. The refresh token is thrown away.
4. The browser keeps that token in memory only (not in storage), uploads the picture straight to Roblox, polls the operation, then sets the element's `Image` to the new ID in one undoable step. More uploads within 15 minutes reuse the token.
5. The upload goes to the Roblox account that approved the window. If that isn't the linked account, the editor says so and stops.

Why this shape:

- **Nothing new is stored.** No Roblox tokens in the database, so nothing to leak or to delete with the account. The privacy policy gains one short paragraph.
- **It works with one app or two.** If the asset scopes need a second Roblox app, only the function's client ID and secret differ.
- **Sign-in stays light.** People who never upload are never asked for upload permission.

The cost: after 15 minutes, the next upload opens the Roblox window again. Roblox may skip its consent screen for an app the user already approved; to be seen when testing.

Decided (owner's choice, 2026-12-22): this design, over storing a 90-day token per user.

As built:

- Preview pictures are kept as WebP, which Roblox doesn't accept, so the browser redraws the picture as a PNG just before uploading.
- The Roblox window comes back to `/roblox-upload.html`, a tiny page that hands the answer to the editor and closes.
- The function checks on the server that the Roblox account that gave permission is the one linked to the Udimo account.

Not in this build: uploading to a group, and replacing an existing asset.

## Roblox app review

The app is in private mode (10 users). Publishing asset scopes needs a demo video of the feature, and "Roblox does not approve scopes for planned or future functionality", so the feature has to be built and working in private mode first.

## Open questions

- The category question above (needs a look at the dashboard).
- Does Roblox show the consent screen every time, or only the first?
- Which scope does polling the operation need? The guide suggests `asset:read`; we ask for both.
- Terms: Creator Terms 3.8 says an app "must accurately obtain and disclose all permissions". The button's hint and the privacy policy must say plainly that the picture is uploaded to the user's Roblox account and reviewed by Roblox.

## Sources

- Assets usage guide: https://create.roblox.com/docs/cloud/guides/usage-assets
- Assets reference: https://create.roblox.com/docs/cloud/reference/features/assets.md
- OAuth 2.0 overview: https://create.roblox.com/docs/cloud/auth/oauth2-overview
- OAuth 2.0 registration: https://create.roblox.com/docs/cloud/auth/oauth2-registration
- OAuth 2.0 reference: https://create.roblox.com/docs/cloud/auth/oauth2-reference
- Supabase provider tokens: https://supabase.com/docs/guides/auth/social-login#provider-tokens
