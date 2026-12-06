<p align="center">
  <img src="apps/web/public/logo.svg" alt="Udimo logo" width="72">
</p>

<h1 align="center">Udimo</h1>

<p align="center">
  A browser editor for Roblox UI. Design visually, make it interactive and animated, then export a real ScreenGui that drops straight into Roblox Studio.
</p>

<p align="center">
  <a href="https://udimo-udsl.vercel.app"><strong>Live demo</strong></a> ·
  <a href="PLAN.md">Roadmap</a> ·
  <a href="#how-it-works">How it works</a>
</p>

<p align="center">
  <img src="https://github.com/christophersotropa/udimo/actions/workflows/ci.yml/badge.svg" alt="CI status">
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license">
</p>

## Why

Building UI in Roblox Studio means typing UDim2 values into a properties panel and pressing Play to see the result. Most web design tools that target Roblox only produce mockup images you then rebuild by hand. Udimo lets you design on a canvas that speaks Roblox (Scale and Offset, AnchorPoint, UICorner, UIListLayout) and exports the actual instances.

![Designing a UI in Udimo](docs/media/demo.gif)

## Features

**Design**

- **Studio-style editing:** Explorer, Properties, snapping, undo/redo, ⌘K command bar
- **Responsive:** desktop, tablet and phone previews, Offset to Scale in one click
- **The classes you use:** Frame, buttons, text, images, ScrollingFrame, CanvasGroup and 12 modifiers
- **Import from Studio:** open an `.rbxmx` ScreenGui, edit it, export it again

**Make it do things**

![Animating a shop window on the timeline in Udimo](docs/media/timelinedemonstration.gif)

- **Logic without scripting:** a node graph that compiles to a readable LocalScript
- **Hover and press looks:** set them in Properties, preview them on the canvas
- **Keyframe animations:** a timeline with Roblox's easing styles, played from the graph

**Export**

- **Real exports:** an `.rbxmx` file or a Luau script, logic and animations included
- **Export checks:** warnings for common problems before you export
- **No account:** runs in your browser and autosaves locally

[See all features →](docs/FEATURES.md)

## How it works

```mermaid
flowchart LR
  Editor["Editor<br/>canvas · explorer · properties<br/>logic graph · timeline"]
  Doc["Document<br/>JSON tree of Roblox instances<br/>+ logic + animations"]
  Out[".rbxmx · Luau · LocalScript"]
  In[".rbxmx from Studio"]
  Editor -- edits --> Doc
  Doc -- renders --> Editor
  Doc -- exporters --> Out
  In -- import --> Doc
```

- The whole design is one **JSON tree that mirrors Roblox instances**. The canvas renders it, the panels edit it, and the exporters write it out.
- The canvas draws each instance as an absolutely positioned HTML element. Roblox UI maps closely to CSS: UICorner becomes `border-radius`, UIStroke a border, UIListLayout flexbox.
- The logic graph and animations live in the same document. `export/logic.ts` compiles them into one readable LocalScript: a local per element it uses, then one handler per event, each with a comment saying when it runs. It only goes one way: code is never turned back into a graph.
- `model/` and `export/` are plain TypeScript with no React, so the core logic is easy to test on its own.

### Keeping exports accurate

The hard part of this project is producing files Studio reads exactly right: enum tokens, fonts, color sequences, default values. `docs/reference/` holds `.rbxmx` files I saved from Roblox Studio itself, and the exporter tests compare Udimo's output against them property by property. When Studio and Udimo disagree, the test fails.

## Tech stack

| Part     | Built with                                        |
| -------- | ------------------------------------------------- |
| Language | TypeScript                                        |
| UI       | React 19, Tailwind CSS                            |
| Graph    | React Flow (`@xyflow/react`) for the logic editor |
| State    | Zustand + Immer (undo/redo via snapshots)         |
| Build    | Vite, npm workspaces                              |
| Testing  | Vitest, about 1,500 tests                         |
| Quality  | Oxlint, Prettier, GitHub Actions CI on every push |
| Hosting  | Vercel                                            |

## Run locally

Requires Node 22.12 or newer.

```sh
npm install
npm run dev      # start the editor at http://localhost:5173
npm test         # run the test suite
npm run build    # type-check and build for production
```

## Project structure

```
apps/web/src/
├─ model/     # document types, Roblox classes, layout, logic graph, animations
├─ export/    # .rbxmx, Luau and LocalScript exporters (+ tests)
├─ import/    # reading .rbxmx files saved from Studio
├─ store/     # document store, undo/redo, autosave
├─ editor/    # React UI: canvas, panels, logic graph, timeline, menus, dialogs
└─ lib/       # UDim2, color, text and geometry helpers
docs/reference/   # .rbxmx files saved from Roblox Studio, used by the tests
```

## Roadmap

Done so far: the editor itself (v0.1.0), then importing `.rbxmx` files, the logic graph, hover and press looks, and keyframe animations (v0.2.0). Next up: AI prompt-to-UI, and signing in with a Roblox account, which could let Udimo upload images to get their asset IDs. See [PLAN.md](PLAN.md) for the full plan.

Eventually I hope to build a Roblox Studio plugin which makes the import and export process more seamless, and users can generate high-quality GUIs directly inside of Studio.

## How it was built

I built Udimo with Claude Code as a pair programmer. I wrote the plan and chose the architecture, reviewed every change before committing, and set up the Roblox Studio reference tests that keep the exporter in check. Each feature went through its own branch, pull request and CI run.

## License

[MIT](LICENSE). Udimo is a fan-made tool and is not affiliated with Roblox Corporation.
