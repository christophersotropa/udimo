# Images by asset ID (build 81 research)

Goal: when an ImageLabel or ImageButton has `Image = rbxassetid://123`, show the real picture on the canvas instead of a placeholder.

Checked on 2026-12-21.

## What Roblox offers

- **No Open Cloud endpoint gives an asset's picture.** Open Cloud is Roblox's official, documented API with API keys and OAuth. Its thumbnails feature only covers user avatars (`/cloud/v2/users/{id}:generateThumbnail`).
- **The legacy Thumbnails API does:** `GET https://thumbnails.roblox.com/v1/assets?assetIds=1,2,3&size=420x420&format=Png`.
  - It works with no sign-in: no cookie, no key.
  - Roblox's docs mark the endpoint "Stable", but the domain is "legacy". They warn: "Legacy APIs with cookie authentication can incorporate breaking changes without notice. We don't recommend them for production applications."
  - Sizes come from a fixed list (for example 150x150, 420x420, 512x512, 700x700). Any other size returns an error.
  - Rate limit seen in its response headers: 50 requests a second (`x-ratelimit-limit: 50, 50;w=1`). Several IDs fit in one request.
  - Response: `{ data: [{ targetId, state, imageUrl }] }`. `state` is `Completed`, `Pending` (still being made, ask again later), `Blocked` (moderated) or `Error` (no such asset, or not an image). For `Error`, `imageUrl` is a generic placeholder, so that case must be treated as "no picture".

## Can the browser call it directly?

- **The lookup: no.** `thumbnails.roblox.com` sends no `Access-Control-Allow-Origin` header. CORS is the browser rule that stops a page from reading a reply from another site unless that site allows it, so the editor can't read the JSON. A preflight (the browser's "may I?" request) gets `405`.
- **The picture itself: yes.** The `imageUrl` points to `tr.rbxcdn.com`, which sends `access-control-allow-origin: *` and a one-year cache. An `<img crossOrigin="anonymous">` can load it, and the canvas thumbnails (build 77) can still draw it.

So only the lookup needs a server: **a Supabase Edge Function**, like the existing `delete-account`.

## Proposed design

1. `supabase/functions/asset-thumbnails/`: the browser sends up to 50 numeric IDs. The function checks they are digits only, asks Roblox with no cookie, and returns each ID's `state` and `imageUrl`. It only ever calls `thumbnails.roblox.com`, never a URL from the request, so it can't be used to fetch arbitrary sites. That kind of attack is called SSRF.
2. Only signed-in users with a linked Roblox account can call it, so it isn't an open proxy for anyone on the internet.
3. In the browser, a plain TypeScript module `lib/assetThumbnails.ts` gathers the IDs on the canvas, asks for them in one batch, remembers answers for the session, and asks again for `Pending` ones after a few seconds. It gets unit tests.
4. The canvas shows the picture in place of the image placeholder. A picture previewed from your computer (build 46) still wins, so nothing changes for those. A missing, blocked or errored ID keeps today's placeholder.
5. Never exported: the `.rbxmx` still only holds `rbxassetid://123`, as today.

## Decal IDs

People often paste a Decal ID instead of an Image ID (Studio quietly swaps one for the other). The thumbnail API works for both: a Decal's thumbnail is its picture. This was tested against real marketplace decals on 2026-12-22, in an earlier version of this build that was replaced. The same tests found that `assetdelivery` answers most decals with `401 Authentication required`, another reason to use thumbnails.

## Picture size

The thumbnail keeps the picture's shape but not its size: it is scaled to fit the size asked for. A 48-pixel icon comes back 700 pixels wide, and a 420×28 strip stays a strip. That's enough for Stretch, Fit, Crop and Tile, which only need the shape. Slice can't be exact, because SliceCenter is measured in the real picture's pixels, so a Roblox picture with Slice is drawn stretched and the panel says a preview picture shows it exactly.

The raw file is also reachable (`assetdelivery.roblox.com/v2/assetId/{id}`), but that's a second legacy API, so it's left out for now.

## Roblox's Terms (read 2026-12-21, Creator Terms 3.7 and 3.8)

Section 3.7, "Use of Roblox APIs", allows apps that use Roblox's APIs ("API Clients"), on conditions. What they mean here:

- **"Only access an API by the means described in the documentation"**: `GET /v1/assets` is documented with no sign-in, and that's how it's called.
- **"Refrain from misrepresenting or masking your identity"**: the function sends an honest `User-Agent` that names Udimo. It doesn't pretend to be a browser.
- **"Not sublicense an API for use by a third party"**: the function is not an open proxy. Only signed-in users with a linked Roblox account can call it, it only returns thumbnails, and it never fetches an address given in the request.
- **"You do not acquire ownership ... of the content"**: pictures are never copied to Udimo's storage. The canvas loads them straight from Roblox's CDN.
- Section 3.8 (third-party apps, the Creator Third Party App Policy) already applies, since Udimo is a Roblox OAuth app (build 74). It also forbids collecting data "to gain insights into Roblox's ... business", so the function keeps no log or record of which assets are looked up.

## Decisions

- **A linked Roblox account is required** (owner's choice, 2026-12-21), as the Phase 5 plan says, through `robloxAccess`. The function also checks the linked account on the server, so a tampered browser can't skip the check.
- **One size, 700×700, PNG.** It's sharp enough for most UI elements, and keeping to one size means one URL per asset.

## Still open

- **Calls from Supabase's servers.** Roblox may treat requests from data centres differently from requests from home connections. Check once the function is deployed.
- **Stability.** It's a legacy endpoint and could change. If it breaks, the canvas falls back to placeholders, so the editor keeps working.

## Sources

- Thumbnails API reference: https://create.roblox.com/docs/cloud/reference/domains/thumbnails.md
- Legacy Thumbnails v1 index: https://create.roblox.com/docs/cloud/legacy/thumbnails/v1
- Open Cloud thumbnails feature: https://create.roblox.com/docs/cloud/features/thumbnails
- Roblox Terms of Use: https://en.help.roblox.com/hc/en-us/articles/115004647846-Roblox-Terms-of-Use
