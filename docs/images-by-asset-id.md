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

1. `supabase/functions/asset-thumbnails/`: the browser sends up to about 50 numeric IDs. The function checks they are digits only, asks Roblox with no cookie, and returns `{ [id]: { state, url } }`. It only ever calls `thumbnails.roblox.com`, never a URL from the request, so it can't be used to fetch arbitrary sites. That kind of attack is called SSRF.
2. Only signed-in users can call it, so it isn't an open proxy for anyone on the internet. (Open question below: should it also require a linked Roblox account?)
3. In the browser, a plain TypeScript module `lib/assetThumbnails.ts` gathers the IDs on the canvas, asks for them in one batch, remembers answers for the session, and asks again for `Pending` ones after a few seconds. It gets unit tests.
4. The canvas shows the picture in place of the image placeholder. A picture previewed from your computer (build 46) still wins, so nothing changes for those. A missing, blocked or errored ID keeps today's placeholder.
5. Never exported: the `.rbxmx` still only holds `rbxassetid://123`, as today.

## Open questions

- **Roblox Terms of Use, "Roblox APIs" section.** Couldn't be read automatically (the help site returns 403). It needs a human read before shipping. This was build 46's blocker.
- **Linked Roblox account or any sign-in?** The plan (Phase 5 decisions) says Roblox features need a linked Roblox account. The lookup itself needs no Roblox permission, so requiring any sign-in would protect the function just as well and let more people use it.
- **Decal IDs.** People often paste a Decal ID, not an Image ID. Studio quietly swaps one for the other; the thumbnail API may show the decal's picture or an `Error`. Test with a real decal during the build.
- **Stability.** It's a legacy endpoint and could change. If it breaks, the canvas falls back to placeholders, so the editor keeps working.

## Sources

- Thumbnails API reference: https://create.roblox.com/docs/cloud/reference/domains/thumbnails.md
- Legacy Thumbnails v1 index: https://create.roblox.com/docs/cloud/legacy/thumbnails/v1
- Open Cloud thumbnails feature: https://create.roblox.com/docs/cloud/features/thumbnails
- Roblox Terms of Use: https://en.help.roblox.com/hc/en-us/articles/115004647846-Roblox-Terms-of-Use
