---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: ["src/landing/landing.css","src/landing/landing.ts"]
---

# Landing page (/)

Mode: Persuade. Audience: solo Roblox developers and UI designers on small teams, fluent in Studio. Job: understand that Udimo exports real instances, then open the editor. Action: "Start designing" opens /edit, no account. Proof: the starter ShopGui and its real exported .rbxmx and Luau; exports checked against Studio-saved files. Constraints: the editor's dark world and one blue; collaboration is presented as a live feature by the owner's decision (Dec 2026), unlabelled; copy stays short.

## Direction contract

THESIS: A Roblox UI is a stack of real instances, and Udimo ships exactly that stack. The page refuses the screenshot-in-a-browser-frame hero: it shows the design pulled apart into its instances, each tagged with the values Studio will receive.

OWN-WORLD: The editor's near-black surfaces (#121212, #181818), hairlines, one blue (accent tokens), mono only for Roblox values. Colour comes from the Roblox UI on show (navy window, green Buy, gold coins) and from collaborators' cursor colours. Headlines in Source Sans 3 Black, Roblox's own default face, already bundled.

STORY: This is real Roblox UI, not a mockup. What I design is what Studio gets. My team can work in it with me. It is free; I start now.

FIRST VIEWPORT: Left: a three-line headline (to 88px), one sentence, a blue "Start designing" button, "No account needed". Right, about half the width: the starter ShopGui as four isometric layers (ScreenGui, Window, Title and coins, BuyButton) with mono leader tags naming class and value.

SIGNATURE INTERACTION AND MOTION: Scrolling collapses and flattens the stack into the finished shop (one scroll-linked move). Elsewhere, single quiet reveals; cursors drift in the collaboration scene. Reduced motion: the stack stays exploded, nothing moves.

FORM: Exploded ScreenGui, position 5 of 7 on the ordered list. seed:9af6128dd299473b

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved

- Sign in / dashboard link in the nav arrives with the dashboard build.
- Collaboration is shown as live before Phase 6 ships; label it or ship it before the site is promoted.
