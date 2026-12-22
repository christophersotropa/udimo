# Showing Roblox images by asset ID (build 81 research)

_December 2026. Everything below was checked by making real requests (curl /
PowerShell) on 22 Dec 2026, not just read in docs — Roblox's own docs leave
most of it out._

## The question

An image element's `Image` property is a content URI like
`rbxassetid://6031075938`. The picture lives on Roblox's servers. Can the
editor, running in a browser, fetch and show it? If not, what's the smallest
server piece that makes it possible?

## Finding 1: the browser can't ask Roblox directly

Browsers enforce **CORS** (Cross-Origin Resource Sharing): JavaScript on
`udimo.app` may only read a response from another site if that site's response
carries an `Access-Control-Allow-Origin` header naming us (or `*`).

Tested with an `Origin: http://localhost:5173` header:

- `https://thumbnails.roblox.com/v1/assets?assetIds=...` → **no CORS header**.
- `https://assetdelivery.roblox.com/v2/assetId/{id}` → **no CORS header**.

So a `fetch()` from the editor is blocked by the browser. The lookup has to go
through a server we run. (Plain `<img>` tags don't need CORS, but we need the
JSON lookup first to learn the picture's URL, and tinting needs CORS too.)

## Finding 2: the thumbnails API is the right lookup

`GET https://thumbnails.roblox.com/v1/assets?assetIds=1,2,3&size=420x420&format=Png`

- **No sign-in needed.** The docs show a bearer token, but unauthenticated
  requests work (tested). Guests get previews too.
- **Batched**: many IDs per request, one small JSON answer:
  `{"data":[{"targetId":..., "state":"Completed", "imageUrl":"https://tr.rbxcdn.com/..."}]}`.
- **Works for Decal IDs as well as Image IDs.** People paste both; a Decal is a
  wrapper asset whose thumbnail is still the picture.
- `state` is `"Completed"` when there's a picture. A bad ID comes back as
  `"Error"` with a placeholder URL (don't show that). Docs mention nothing, but
  moderated / still-processing assets can report other states — treat anything
  that isn't `Completed` as "no picture".
- **Rate limit**: `x-ratelimit-limit: 50` per second per IP (read from response
  headers). Batching keeps us far under it.

### Why not asset delivery (the original file)?

`assetdelivery.roblox.com/v2/assetId/{id}` would give the original pixels
(best for Slice/Tile fidelity), but tested against real marketplace decals it
answered **401 "Authentication required"** for most of them — only some
marketplace-distributed images are public. It also returns short-lived signed
URLs, and for a Decal ID it returns XML, not the picture. Too many holes; the
thumbnails API covers everything with one caveat (next).

## Finding 3: the picture's own URL is browser-friendly

The returned `imageUrl` (on `tr.rbxcdn.com` / `t1.rbxcdn.com`…) sends:

- `access-control-allow-origin: *` — so the browser can load it directly,
  including into a `<canvas>` (with `crossOrigin="anonymous"`) for the
  ImageColor3 tint.
- `cache-control: max-age=31536000` — cached for a year; the `180DAY-` name
  suggests the URL itself stays valid a long time.

So our server function only translates **asset IDs → CDN URLs**; the image
bytes never pass through it.

## Finding 4 (caveat): thumbnails are re-rendered, not the original

Tested with an asset whose source file is a known 96×96 PNG:

- The 420×420 thumbnail is **upscaled** from the 96×96 original.
- Asking for non-square sizes (728×90, 160×600) showed the picture is scaled
  to **fill** the requested box and the overflow is **cropped** ("cover"), not
  letterboxed.

Consequences for the canvas:

- A very wide or tall source previews as a cropped 420×420 square.
- `SliceCenter` is given in the original's pixels, so 9-slice previews are
  approximate when the original isn't 420×420.
- The existing "preview picture from your computer" (build 46) remains the
  faithful path and always wins over the asset thumbnail.

Good enough for an editor preview; the export is untouched by any of this.

## Decision

A **Supabase Edge Function** (`asset-thumbnails`), following the
`delete-account` pattern already in the repo:

- `POST { ids: ["123", ...] }` → `{ urls: { "123": "https://tr.rbxcdn.com/..." | null } }`.
- No sign-in required (`verify_jwt: false` + its own CORS headers): previews
  must work for guests. It's safe to expose: it only ever calls this one
  read-only Roblox endpoint, validates that every ID is digits, and caps the
  batch at 100 IDs.
- The browser caches results in memory and loads the pictures straight from
  `rbxcdn.com`.

Not a Vercel function: the repo already deploys Edge Functions, and keeping
all server code in `supabase/functions/` means one pattern to learn. Build 82
(uploads) will need Supabase auth on the server anyway.

If Supabase isn't configured (fresh clone, CI), the editor keeps today's
behaviour: the grey placeholder icon.
