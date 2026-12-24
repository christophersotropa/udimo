# Udimo — Project Plan

Udimo is a browser editor for building Roblox UI visually. You drag and drop frames, text and buttons, then download a real `.rbxmx` file that drops into Roblox Studio as a working ScreenGui. No plugin required, no rebuilding by hand.

## Goals

1. **A real file, zero install.** Download `.rbxmx`, or copy one Luau script into the Command Bar. Both put a working ScreenGui in StarterGui.
2. **Straightforward first.** The editor speaks Roblox (UDim2, Scale vs Offset, AnchorPoint) but hides it until you need it. One "Make responsive" button converts pixel sizes to Scale.
3. **Free and open source.** Simple landing page, no sign-up, straight into the editor.

## Roadmap

Phase 1 (the MVP) is the only phase that has to be great; everything after it is optional. Phases 0 and 1 run in order, Phases 2 to 4 can be reordered, and Phase 6 needs Phase 5's accounts.

**Order decided (Nov 2026):** finish Phase 1 with real images and more of Studio's properties (the builds after 48), then importing `.rbxmx` (Phase 2), then scripting with a node graph (Phase 4), with AI (Phase 3) last. BillboardGui and SurfaceGui come later. Releases are only tagged when the project owner says so.

### Phase 0 — Groundwork

- [x] GitHub repo, license, README
- [x] Vite + React + TypeScript app scaffolded, Tailwind added
- [x] Oxlint, Prettier, VS Code settings
- [x] CI on GitHub Actions: lint, test, build on every push
- [x] "Hello world" deployed to a live URL

### Phase 1 — MVP editor

**Document and canvas**

- [x] Instance tree model with a ScreenGui root
- [x] Elements: Frame, TextLabel, TextButton, TextBox, ImageLabel, ImageButton, ScrollingFrame
- [x] Modifiers as toggles: UICorner, UIStroke, UIGradient, UIPadding, UIListLayout, UIGridLayout, UIAspectRatioConstraint
- [x] Canvas inside a device frame (PC, tablet, phone presets), zoom and pan
- [x] Click and Shift-click to select, or drag a box across empty canvas; drag to move; 8 handles to resize; arrow keys to nudge
- [x] Snapping and alignment guides against siblings and the parent
- [x] Insert objects: right-click menu (searchable) and the Insert menu

**Panels**

- [x] Explorer tree: drag to reparent or reorder, rename, hide, lock
- [x] Properties: Position and Size as UDim2 (Scale + Offset), AnchorPoint, colors with transparency, text, font, TextScaled, ZIndex, LayoutOrder, Visible, image asset ID
- [x] "Make responsive" button: convert Offset to Scale (and back)

**Editing basics**

- [x] Undo and redo, copy and paste, duplicate, delete, wrap selection in a Frame
- [x] Autosave in the browser; open and save a project `.json` file

**Export**

- [x] Download `.rbxmx`
- [x] Copy a Luau builder script for the Command Bar
- [x] Export warnings (an image with no asset ID, text likely to overflow on phones)

### Phase 2 — Polish and round trip

- Import an existing `.rbxmx` ScreenGui, edit it, export it again
- Starter templates: shop, HUD, inventory, settings, daily reward
- Align and distribute for multi-select
- Reusable components
- Companion Studio plugin: paste a short code and the GUI lands in StarterGui
- Shortcut cheat sheet and a first-run tour

### Phase 3 — AI prompt to UI

- Describe a screen, get an editable layout (not an image)
- "Edit selection with AI"
- AI output is validated against the same schema the editor uses
- Decided for the eighth sprint (Dec 2026):
  - **Bring your own API key.** Each user pastes their own Claude API key. The browser calls Claude directly, so the site pays for nothing and Udimo's servers never see the key.
  - **Claude only, to start.** The code that calls it stays in one file, so another provider could be added later.
  - **No Python service.** It was planned for checking the AI's output with Pydantic, but the editor already checks documents in TypeScript, and a second set of rules would have to be kept in step. Zod does Pydantic's job in the browser.
  - **The AI answers in its own small format** (`src/ai/design.ts`), not as a document: a flat list where each element names its parent, because Claude's structured outputs can't be recursive. Udimo turns it into a document and runs the project file check on it.
  - **No invented images.** The AI can place image elements, but never makes up asset IDs.

### Phase 4 — Interactions, scripts and animation

- A node graph first (like Blueprints): event nodes (Activated, MouseEnter), action nodes (set Visible, tween, fire a RemoteEvent) and logic. It's data in the document, compiled to a readable LocalScript by `export/`
- Decided (Nov 2026):
  - **One way only.** Graphs are made in Udimo, saved in the project file, and exported as code. Code is never turned back into a graph: a LocalScript can hold any Luau, so that would be a decompiler. Importing a `.rbxmx` lists its scripts as left out, as it does now.
  - **One graph per ScreenGui**, exported as one LocalScript (may change later).
  - **The node canvas uses React Flow** (`@xyflow/react`, MIT), from build 60.
  - **The graph editor sits behind a Design / Logic switch in the top bar** (to be reviewed once it's in use).
  - **Intuitive but professional.** Wires show the order things happen in; each node's settings live inside it. Value wires only come with logic (build 64).
  - **Element references are by id** (build 61). Renaming or moving an element can't break the graph: the node follows it, and the script finds it by its new name at export. What can break it is a rename that gives two siblings the same name, so that's an export warning when the graph uses one. Deleting an element leaves its graph nodes marked "Element deleted" (undo brings it back), with a status bar notice and an export warning.
- ~~Interaction presets as ready-made graphs~~: dropped in December 2026 (build 65 was built, then not merged). Building the graph by hand stays the way in.
- Hover and press states
- Tween animations on a simple timeline (TweenService)
- A generated LocalScript ships inside the export
- Decided for the fourth sprint (Dec 2026):
  - **Hover and press states live on the Design side**, per element (like CSS `:hover`): they're styling, previewed on the canvas, and compiled to tweens in the same LocalScript as the graph. Building them by hand in the graph (When hovered → Tween) still works.
  - **AutoButtonColor is turned off** on a button that gets a Hover or Pressed state, so Roblox's own darkening doesn't fight it, and the Properties panel says so.
  - **RemoteEvents live outside the ScreenGui**, in ReplicatedStorage, so the `.rbxmx` can't carry them. The Luau builder script creates the missing ones; the `.rbxmx` export lists the ones to add by hand. The LocalScript finds them with `WaitForChild`. Server scripts stay out of scope: Udimo makes UI.
  - **The animation editor is a keyframe timeline for UI properties**: an animation is tracks (one element's property each) of keyframes (a time, a value, an easing), played by a "Play animation" node, optionally looping, and compiled to TweenService. Only properties TweenService can animate; not Roblox's character Animation Editor (rigs and KeyframeSequences).

### Phase 5 — Accounts and cloud storage

- Sign in, cloud saves with thumbnails and version history, share links
- **Roblox OAuth is planned** (Dec 2026, owner's note): sign in with a Roblox account. It may change features for the better, to check when it's added: showing images by asset ID (on hold since build 46), uploading previewed pictures to Roblox so they get a real asset ID, and Phase 5's sign-in itself. Anything it needs a secret for runs on the server (see Security).
- Decided for the fifth sprint (Dec 2026):
  - **Signing in is optional.** Without an account the editor works as it does today: autosave in this browser, open and save a `.json` file, export. A short notice says what signing in adds. Goal 3 ("no sign-up, straight into the editor") still holds.
  - **Three ways to sign in: Roblox, GitHub and Google.** Every account gets cloud saves, history and share links. Roblox features (images by asset ID, uploading pictures to Roblox) need a linked Roblox account, so a GitHub or Google account can link one later, and the editor says why a feature is locked.
  - **Supabase does the accounts, database and file storage.** Roblox is added to it as a custom OpenID Connect provider, so the Roblox client secret sits in Supabase's dashboard, never in this repo. Only Supabase's public "anon" key reaches the browser; Row Level Security rules in the database make sure each person can only read and write their own projects.
  - **The database's shape is code.** Tables and security rules are SQL files in `supabase/migrations/`, committed like everything else, so the setup can be rebuilt and reviewed.
  - **A privacy policy ships with sign-in**, and is updated in the same build as any feature that changes what's stored. Deleting your account deletes your projects.
  - **The dashboard waits.** Until the landing page and dashboard (after Phase 6), cloud projects open from a simple dialog in the editor.

### Phase 6 — Collaboration

- Live multi-user editing with cursors, comments pinned to elements
- Decided for the seventh sprint (Dec 2026):
  - **Supabase Realtime carries it.** Realtime is the part of Supabase that pushes messages between open browsers. Its Broadcast channels send changes and cursors, and its Presence feature tracks who is in a project. It comes with the Supabase library already installed, so there is no new dependency or service. (Yjs, a library that merges simultaneous edits by itself, was the alternative: sturdier, but the document store would have to be rebuilt around it.)
  - **Changes travel as small messages**, not whole documents: "set this property", "add this element", "remove this one". They're worked out by comparing the document before and after an edit, in plain TypeScript with tests (`src/model/`).
  - **The last change wins, per property.** Two people changing different properties of one element both keep their change; two people changing the same property at once get the later one. Deleting an element beats editing it.
  - **The database stays the saved copy.** Someone joining loads the saved project, then listens. A browser that missed messages (a dropped connection) reloads the saved copy instead of guessing.
  - **People join by invite link.** The owner makes an edit link in the Share dialog; opening it signed in makes you an editor of that project. The owner can remove people and turn the link off. The read-only share link stays as it is.
  - **Only members get in.** Row Level Security lets editors read and save the project, and the project's Realtime channel is private: the database checks membership before anyone can join it.
  - **Undo only undoes your own changes**, never a teammate's.
  - **Editing together needs an account.** Guests and solo projects work exactly as before.
  - **The privacy policy is updated** in the builds that store something new (who is a member, comments).

### Phase 7 — Landing page and dashboard

- Moved ahead of Phase 6 (Dec 2026, owner's note): the landing page and dashboard are built first, and revisited once later features such as collaboration ship (no placeholders for them in the dashboard until then)
- The landing page lives at `/`; the editor moved to `/edit`. Old links to `/` that carry a share token or a sign-in are forwarded
- The dashboard lives at `/projects`. Its cards are links into the editor: `/edit` (this device's design), `/edit?project=<id>` (a cloud project) and `/edit?new=blank`. The editor holds one design at a time, so the dashboard asks before replacing work that isn't saved anywhere else
- The landing page shows collaboration as a working feature before Phase 6 ships (owner's decision, Dec 2026). Phase 6 shipped in builds 88–93b, and build 94 brought the page in line with it
- A landing page that explains Udimo and goes straight into the editor
- A dashboard for signed-in users: recently opened projects, and "New project" from a set of examples
- Guests can still skip both and use the editor without an account; the landing page says what an account adds

## Tech stack

The MVP needs no server: export runs in the browser, so hosting is free.

| Layer                | Choice                                     | Why                                                                                                                                  | Phase |
| -------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| Language             | TypeScript                                 | Roblox properties have strict shapes (UDim2, Color3, enums); types catch a bad export before Studio does                             | 0     |
| App framework        | React + Vite                               | Fast dev server, simple setup                                                                                                        | 0     |
| App styling          | Tailwind CSS                               | Only for the editor's own panels, not the user's GUI                                                                                 | 0     |
| Canvas               | Plain HTML elements, absolutely positioned | Roblox UI maps almost 1:1 to CSS (UICorner = border-radius, UIStroke = border, UIGradient = linear-gradient, UIListLayout = flexbox) | 1     |
| State                | Zustand + Immer                            | One small store for the document; Immer's structural sharing makes undo snapshots cheap                                              | 1     |
| Tests                | Vitest                                     | Same config as Vite; used most on the exporter                                                                                       | 0     |
| Lint and format      | Oxlint + Prettier                          | Format on save, catch mistakes early; Oxlint is a much faster ESLint alternative                                                     | 0     |
| Hosting              | Vercel, free tier                          | Every push to `main` redeploys; PRs get preview links                                                                                | 0     |
| Studio plugin        | Luau + Rojo                                | Plugin code lives in this repo                                                                                                       | 2     |
| AI                   | Claude API, called from the browser; Zod   | One Zod schema tells Claude what to send back and checks what it sent                                                                | 3     |
| Accounts and storage | Supabase (Postgres, auth, storage)         | Auth and storage built in                                                                                                            | 5     |
| Collaboration        | Yjs                                        | Standard CRDT library for live editing                                                                                               | 6     |

**The key decision:** the editor's document is a JSON tree that mirrors Roblox instances (class, name, properties, children). The canvas reads it, the exporters write it, the AI produces it, Supabase stores it, Yjs syncs it.

## How export works

One element in the editor's document:

```json
{
  "id": "n7",
  "className": "TextButton",
  "name": "BuyButton",
  "parentId": "n3",
  "props": {
    "Size": { "xs": 0.4, "xo": 0, "ys": 0, "yo": 48 },
    "Position": { "xs": 0.5, "xo": 0, "ys": 1, "yo": -24 },
    "AnchorPoint": { "x": 0.5, "y": 1 },
    "BackgroundColor3": { "r": 0.2, "g": 0.8, "b": 0.4 },
    "Text": "Buy"
  },
  "modifiers": { "UICorner": { "radius": { "s": 0, "o": 12 } } }
}
```

The exporter writes Roblox's XML model format. The root is `<roblox version="4">`, each instance is an `<Item class="..." referent="...">` with typed properties, children nest inside their parent, and enums are written as numbers. Reference: [Rojo's unofficial format spec](https://dom.rojo.space/xml.html).

```xml
<roblox version="4">
  <Item class="ScreenGui" referent="RBX1">
    <Properties><string name="Name">ShopGui</string></Properties>
    <Item class="Frame" referent="RBX2">
      <Properties>
        <string name="Name">Panel</string>
        <UDim2 name="Size"><XS>0.5</XS><XO>0</XO><YS>0.6</YS><YO>0</YO></UDim2>
        <Color3 name="BackgroundColor3"><R>0.1</R><G>0.1</G><B>0.15</B></Color3>
      </Properties>
    </Item>
  </Item>
</roblox>
```

**Getting it into Studio:**

1. **Insert from File** (recommended): right-click StarterGui in the Explorer, choose Insert from File, pick the `.rbxmx`.
2. **Drag and drop** into the viewport. It may land in Workspace; move it into StarterGui.
3. **Luau script:** paste a generated `Instance.new` script into the Command Bar.

**Known limits:** images must already be uploaded to Roblox (`rbxassetid://`); fonts preview with the closest web font; the browser preview is close to Studio, not pixel-identical.

**Testing:** GUIs saved from Studio as `.rbxmx` live in `docs/reference/`, and unit tests compare the exporter's output against them.

### Reference test case: Pet Inventory

Phase 1 is done when Udimo can rebuild this layout and Studio opens the export looking the same. Tests use placeholder shapes, not real game art.

```text
ScreenGui  PetInventoryGui
└─ Frame  Window                    UICorner, thick UIStroke
   ├─ Frame  Header
   │  ├─ ImageLabel  PawIcon
   │  └─ TextLabel  Title           outlined text
   ├─ ImageButton  CloseButton      AnchorPoint (0.5, 0.5) on the top-right corner
   ├─ ScrollingFrame  PetGrid
   │  ├─ UIGridLayout               3 columns
   │  ├─ UIPadding
   │  └─ Frame  PetSlot  (x6)       UICorner, UIStroke
   │     ├─ ImageLabel  PetIcon
   │     ├─ TextLabel  PetName
   │     └─ Frame  SelectedDot
   └─ Frame  DetailsPanel           UICorner, UIStroke
      ├─ TextLabel  PetName
      ├─ TextLabel  Rarity
      ├─ ImageLabel  PetImage
      ├─ TextLabel  Level
      ├─ Frame  XPBar
      │  └─ Frame  Fill             Size X (Scale) = progress
      ├─ TextButton  EquipButton
      └─ ImageButton  DeleteButton
```

## Repo layout

Folders are created when their phase starts.

```text
udimo/
├─ .github/workflows/ci.yml   # lint + test + build on every push and PR
├─ .vscode/                   # recommended extensions, format on save
├─ apps/web/                  # the editor
│  └─ src/
│     ├─ app/                 # app shell, layout, routes
│     ├─ editor/canvas/       # canvas, selection, handles, guides
│     ├─ editor/panels/       # Explorer, Properties, Palette, Toolbar
│     ├─ model/               # types, Roblox class definitions, defaults
│     ├─ store/               # document store, undo/redo
│     ├─ export/              # rbxmx.ts, luau.ts (+ tests)
│     ├─ import/              # rbxmx parser (Phase 2)
│     ├─ ai/                  # AI prompt to UI: format, checks, Claude client (Phase 3)
│     └─ lib/                 # udim2, color, ids, geometry helpers
├─ plugin/                    # Roblox Studio plugin (Phase 2)
├─ supabase/migrations/       # database tables and security rules as SQL (Phase 5)
├─ docs/                      # this plan, decisions, reference .rbxmx files
└─ package.json               # npm workspaces root
```

`model/` and `export/` contain no React, just plain TypeScript, so they're easy to test and reusable later.

## Git workflow

- Commit when one thing you can describe in a sentence is done and the app still runs. Push at the end of every session.
- Messages follow [Conventional Commits](https://www.conventionalcommits.org/): `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `ci`, `style`. Example: `feat(canvas): drag to move selected element`.
- Every feature: issue → branch (`feat/resize-handles`) → pull request with "Closes #N" → CI passes → squash merge.
- Tag a release per phase: `v0.1.0` for Phase 1, `v0.2.0` for Phase 2.

## Security

- Commits use a GitHub noreply email.
- Secret scanning, push protection and Dependabot are on.
- `.env*`, `node_modules/`, `dist/` and `.DS_Store` are git-ignored.
- No keys in code. Anything shipped to the browser is public, so server keys (Supabase service role) live only on the server or in Vercel environment variables. A user's own Claude API key stays in their browser and is only ever sent to Anthropic.
- A committed key gets revoked and replaced, not just deleted.

## First sprint

| #   | Build                                                            | Commit                                           |
| --- | ---------------------------------------------------------------- | ------------------------------------------------ |
| 1   | Create the repo, security settings, clone                        | `chore: ignore macOS and env files`              |
| 2   | Scaffold Vite + React + TypeScript in `apps/web`, npm workspaces | `chore: scaffold Vite + React + TypeScript app`  |
| 3   | Tailwind                                                         | `chore: add Tailwind CSS`                        |
| 4   | Oxlint, Prettier, `.vscode/`                                     | `chore: add Prettier and VS Code settings`       |
| 5   | GitHub Actions                                                   | `ci: lint, test and build on every push`         |
| 6   | Deploy to Vercel                                                 | `docs: add live demo link`                       |
| 7   | Empty three-panel editor layout                                  | `feat(editor): add three-panel editor layout`    |
| 8   | Document types (node, UDim2, Color3)                             | `feat(model): define instance tree types`        |
| 9   | Zustand store with tests                                         | `feat(store): add document store with node CRUD` |
| 10  | Render Frames and TextLabels                                     | `feat(canvas): render Frames and TextLabels`     |
| 11  | `.rbxmx` exporter + Download                                     | `feat(export): download ScreenGui as .rbxmx`     |
| 12  | Select and drag                                                  | `feat(canvas): select and drag elements`         |
| 13  | Resize handles                                                   | `feat(canvas): resize with handles`              |
| 14  | Properties panel                                                 | `feat(panels): add properties panel`             |
| 15  | Undo and redo                                                    | `feat(store): undo and redo`                     |

## Second sprint

Finishes Phase 1. Each build that adds a class or modifier starts by saving a reference `.rbxmx` from Studio into `docs/reference/`, and its golden test checks the exporter against it.

| #   | Build                                                                                                                    | Commit                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| 16  | Insert palette: click to add a Frame or TextLabel                                                                        | `feat(panels): add insert palette`                         |
| 17  | Keyboard: delete, duplicate, arrow keys to nudge                                                                         | `feat(editor): delete, duplicate and nudge`                |
| 18  | Explorer tree: select, rename, hide, lock                                                                                | `feat(panels): add explorer tree`                          |
| 19  | Explorer drag and drop: reparent and reorder                                                                             | `feat(panels): drag to reparent in explorer`               |
| 20  | Autosave in the browser; open and save a project `.json`                                                                 | `feat(store): autosave and project files`                  |
| 21  | Copy and paste; wrap selection in a Frame                                                                                | `feat(editor): copy, paste and wrap in Frame`              |
| 22  | TextButton and TextBox                                                                                                   | `feat(canvas): add TextButton and TextBox`                 |
| 23  | ImageLabel, ImageButton and ScrollingFrame                                                                               | `feat(canvas): add images and ScrollingFrame`              |
| 24  | Modifiers in the model; UICorner and UIStroke                                                                            | `feat(model): add UICorner and UIStroke`                   |
| 25  | UIGradient, UIPadding, UIAspectRatioConstraint                                                                           | `feat(model): add gradient, padding and aspect ratio`      |
| 26  | UIListLayout and UIGridLayout                                                                                            | `feat(canvas): add list and grid layouts`                  |
| 27  | Device presets (PC, tablet, phone), zoom and pan                                                                         | `feat(canvas): device presets, zoom and pan`               |
| 28  | Snapping and alignment guides                                                                                            | `feat(canvas): snap to siblings and parent`                |
| 29  | "Make responsive": Offset to Scale and back                                                                              | `feat(panels): add make responsive button`                 |
| 30  | Fonts and TextScaled                                                                                                     | `feat(canvas): fonts and TextScaled`                       |
| 31  | Luau builder script for the Command Bar                                                                                  | `feat(export): copy Luau builder script`                   |
| 32  | Export warnings                                                                                                          | `feat(export): warn about common export problems`          |
| 33  | Rebuild the Pet Inventory reference; fix what it finds                                                                   | `test: rebuild the Pet Inventory reference`                |
| 34  | UI overhaul 1: editor shell and export dialog                                                                            | `feat(editor): new top bar and export dialog`              |
| 35  | UI overhaul 2: right-click menus and Explorer (replaces the Insert panel)                                                | `feat(panels): right-click insert and explorer redesign`   |
| 36  | UI overhaul 3: Properties panel redesign                                                                                 | `style(panels): redesign the properties panel`             |
| 37  | UI overhaul 4: toolbar insert tools (draw to add) and canvas labels                                                      | `feat(canvas): draw tools and guide labels`                |
| 38  | New look: theme, top bar with menus, canvas, status bar (draw tools removed)                                             | `feat(editor): new look with menu bar and status bar`      |
| 39  | Explorer and right-click menu in the new look                                                                            | `style(panels): explorer and context menu in the new look` |
| 40  | Studio-style Properties; Rotation, ClipsDescendants, BorderSizePixel                                                     | `feat(panels): studio-style properties`                    |
| 41  | Export dialog redesign; LocalScript stubs; checks listed by path                                                         | `feat(export): export dialog redesign and script stubs`    |
| 42  | ~~Preview: play-test the UI~~ (dropped)                                                                                  | —                                                          |
| 43  | Double-click a text element on the canvas to edit its text                                                               | `feat(canvas): edit text in place`                         |
| 44  | Font weights per font, named like Studio, plus italic (B and I toggles)                                                  | `feat(model): font weights and italic`                     |
| 45  | Dockable side panels: resize, move to either side, or stack both on one side (like Studio)                               | `feat(editor): dockable side panels`                       |
| 46  | Real images on the canvas: preview pictures from your computer (pick or drop a PNG, JPG or BMP); not exported            | `feat(canvas): preview real images`                        |
| 47  | Fix the stray white lines on the canvas in Safari (seams in the scaled checkerboard)                                     | `fix(canvas): stray white lines in Safari`                 |
| 48  | Smooth Explorer dragging: the row itself slides with the pointer and the others make room                                | `feat(explorer): smooth row dragging`                      |
| 49  | Text options: TextWrapped, TextXAlignment and TextYAlignment, TextTransparency, RichText, TextTruncate, LineHeight       | `feat(model): more text options`                           |
| 50  | Image options: ImageColor3, ImageTransparency, ScaleType (Stretch, Fit, Crop, Tile, Slice) with SliceCenter and TileSize | `feat(model): image options and 9-slice`                   |
| 51  | Sizing helpers: AutomaticSize, UIScale, UISizeConstraint, UITextSizeConstraint                                           | `feat(model): automatic size, scale and size constraints`  |
| 51b | Draw AutomaticSize on the canvas (elements grow to fit their text and children); dragging inside a UIScale'd element     | `feat(canvas): draw AutomaticSize`                         |
| 52  | ScrollingFrame options: AutomaticCanvasSize, ScrollingDirection, ScrollBarImageColor3                                    | `feat(model): scrolling frame options`                     |
| 53  | CanvasGroup (GroupTransparency, GroupColor3)                                                                             | `feat(model): add CanvasGroup`                             |
| 54  | Selection box: drag across empty canvas to select every element it touches (Shift + drag adds to the selection)          | `feat(canvas): drag a box to select`                       |
| 55  | `.rbxmx` importer: read a Studio file into a document, with a report of what was left out (no UI yet)                    | `feat(import): read .rbxmx files into a document`          |
| 56  | Import in the editor: File menu, command field and dropping a file on the canvas                                         | `feat(editor): import .rbxmx files`                        |
| 57  | UIPageLayout: a Frame's children become pages, one shown at a time; flip pages on the canvas while editing               | `feat(model): add UIPageLayout`                            |
| 58  | Flex layouts: UIFlexItem, plus UIListLayout's flex options (HorizontalFlex, VerticalFlex, Wraps, ItemLineAlignment)      | `feat(model): add UIFlexItem and flex list layouts`        |

Showing images by Roblox asset ID was on hold here: it needs Roblox's legacy thumbnail API through a server function, and Roblox's Terms of Use needed checking first (build 46 research). Done in build 81, with a linked Roblox account (`docs/images-by-asset-id.md`).

Each of 49–53, 57 and 58 starts with a reference `.rbxmx` saved from Studio (see above). Importing `.rbxmx` (55–56, Phase 2) was moved ahead of 51–54 in November 2026. Build 54 was "More of Roblox's built-in fonts" until late November 2026, when the selection box took its place; the fonts build is saved for later (it starts with a reference `.rbxmx` too). After these: the node graph (Phase 4, below), then AI (Phase 3).

Also saved for later: more of Roblox's built-in fonts (the old build 54; it starts with a reference `.rbxmx`). Alt + drag to draw a selection box inside an element and select its children, for designs where a full-screen background Frame leaves no empty canvas to start a box from (follows build 54).

Tag `v0.1.0` (the end of Phase 1) when the project owner says so. It's a separate step, not part of a build.

## Third sprint: the node graph

Phase 4's first part (see its decisions above). Hover and press states, the tween timeline and RemoteEvents come in the fourth sprint.

| #   | Build                                                                                                                                                        | Commit                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| 59  | Graph data and compiler, no UI yet: the graph saved in the project, first nodes (pressed, hover, show, hide, toggle), a readable LocalScript in both exports | `feat(model): logic graph and LocalScript compiler`   |
| 60  | Logic editor: Design / Logic switch, node canvas (React Flow), add nodes from a right-click search, connect and delete wires, undo                           | `feat(logic): node graph editor`                      |
| 61  | Element references: drag from the Explorer, pick an element on a node, warnings when one is renamed or deleted                                               | `feat(logic): element references`                     |
| 62  | Live code preview beside the graph, highlighting the selected node's lines                                                                                   | `feat(logic): live code preview`                      |
| 63  | More actions: set text, set a property, tween (TweenService), wait                                                                                           | `feat(logic): text, property, tween and wait actions` |
| 64  | Logic: branch, compare, variables, with value wires                                                                                                          | `feat(logic): branches, comparisons and variables`    |
| 65  | ~~Presets as ready-made graphs: open a frame, close button, tabs, toggle~~ Dropped (Dec 2026): built, then not merged                                        | none                                                  |

## Fourth sprint: interactions and animation

Finishes Phase 4 (see its decisions above). Numbering carries on from 66; 65 stays recorded as dropped.

| #   | Build                                                                                                                                                                                                                                                           | Commit                                             |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 66  | More events and a value: pressed down, released, a text box submitted (Enter), "When the UI starts" (runs once); a Get property value node (number and true/false properties)                                                                                   | `feat(logic): more events and get property`        |
| 67  | Hover and press states, data and compiler: per element, a Hover and a Pressed look (colours, transparency, size) with a transition time, compiled to tweens in the LocalScript; AutoButtonColor turned off                                                      | `feat(model): hover and press states`              |
| 68  | States in the editor: a States section in Properties, and a Normal / Hover / Pressed switch to preview each look on the canvas                                                                                                                                  | `feat(panels): edit hover and press states`        |
| 69  | RemoteEvents: a "Tell the server" action and a "When the server says" event, by RemoteEvent name; the builder script creates missing ones in ReplicatedStorage, the export lists them. Starts with research: creating one safely when the name is already taken | `feat(logic): remote events`                       |
| 70  | Animations, data and compiler: tracks of keyframes (an element's property over time, easing per keyframe, optional loop), a "Play animation" action, compiled to TweenService                                                                                   | `feat(model): keyframe animations`                 |
| 71  | Timeline editor: a panel under the canvas with a track per property and draggable keyframes; select one to edit its time, value and easing; a playhead (split in two, Dec 2026)                                                                                 | `feat(timeline): animation timeline editor`        |
| 71b | Timeline preview on the canvas: scrub the playhead to see the UI at that moment, and a Play button (Roblox's easing curves re-created in the browser)                                                                                                           | `feat(timeline): preview animations on the canvas` |
| 72  | Graph quality of life: copy, paste and duplicate graph nodes, and comment boxes to group them                                                                                                                                                                   | `feat(logic): copy, paste and comments`            |

## Fifth sprint: accounts and cloud storage

Phase 5 (see its decisions above). Numbering carries on from 73. Builds 80–82 need Roblox sign-in, which waits on Roblox approving the app (Dec 2026), so 83 was done before them. Builds marked "starts with research" write what they find to `docs/` before any code.

| #   | Build                                                                                                                                                                                                                                                                                                                    | Commit                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| 73  | Supabase setup, starts with research: how Roblox's OpenID Connect works with Supabase (scopes, no email, redirect URLs for localhost and Vercel previews, any Roblox age or app-review limits). Then the Supabase client, `.env.example`, and a `src/lib/supabase.ts`                                                    | `chore: add supabase client and setup notes`      |
| 74  | Sign in and out: an account button in the top bar with Roblox, GitHub and Google; your avatar and name when signed in; the guest notice saying what signing in adds; first privacy policy page                                                                                                                           | `feat(auth): sign in with roblox, github, google` |
| 75  | Projects table: `supabase/migrations/` with a `projects` table (owner, name, document, updated time) and Row Level Security; a plain TypeScript `cloud/` module to save, load and list projects, with tests                                                                                                              | `feat(cloud): projects table and client`          |
| 76  | Cloud saves in the editor: save to the cloud, an Open dialog listing your projects, autosave to the cloud for cloud projects, and a warning if the project changed in another tab                                                                                                                                        | `feat(cloud): save and open cloud projects`       |
| 77  | Thumbnails: a small picture of the canvas saved with cloud saves, shown in the Open dialog. Kept in the project's row, not Supabase Storage (Dec 2026): a few KB, same security rules, deleted with the project                                                                                                          | `feat(cloud): project thumbnails`                 |
| 78  | Version history: a snapshot on each manual save and every few minutes of autosave; a History panel to preview and restore (restoring adds a new version, it never deletes)                                                                                                                                               | `feat(cloud): version history`                    |
| 79  | Share links: a read-only link to a project; it opens in the editor with editing off and a "Make a copy" button (guests get a local copy); turn the link off any time                                                                                                                                                     | `feat(cloud): share links`                        |
| 80  | Link a Roblox account to a GitHub or Google account (Account settings, through Supabase's manual linking), unlink it when there's another way to sign in, and `robloxAccess` gives the reason a Roblox feature is locked. Roblox sign-in is always offered, since Supabase's public settings don't list custom providers | `feat(auth): link a roblox account`               |
| 81  | Images by asset ID, starts with research (on hold since build 46): show the real picture for an image's asset ID on the canvas, through a small server function if Roblox's API can't be called from the browser                                                                                                         | `feat(canvas): show images by asset id`           |
| 82  | Upload pictures to Roblox, starts with research: send a previewed picture to Roblox with the signed-in user's permission and put the new asset ID on the element                                                                                                                                                         | `feat(cloud): upload images to roblox`            |
| 83  | Account settings: see what's stored, download all your projects, delete your account and everything in it; privacy policy brought up to date                                                                                                                                                                             | `feat(auth): account settings and deletion`       |

## Sixth sprint: landing page and dashboard

Phase 7, done before Phase 6 (see its notes above). Numbering carries on from 84.

| #   | Build                                                                                                                                                                                                                                     | Commit                           |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| 84  | Landing page at `/`: the starter ShopGui pulled apart into its instances, folding together as you scroll; real export samples; logic, collaboration and a closing call to start. The editor moves to `/edit`, and old links are forwarded | `feat(landing): landing page`    |
| 85  | Dashboard: recently opened projects (cloud projects when signed in, this device's design for guests), a new blank project, and what an account adds                                                                                       | `feat(dashboard): projects page` |
| 86  | Templates: start a new project from a set of examples (Shop, Pet Inventory, and more)                                                                                                                                                     | `feat(dashboard): templates`     |
| 87  | Account link: the landing page's top bar links to sign-in, or to your projects when you're signed in. (Spots held in the dashboard for collaboration and Roblox features were dropped: they come with those features)                     | `feat(landing): account link`    |

## Seventh sprint: collaboration

Phase 6 (see its decisions above). Numbering carries on from 88.

| #   | Build                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Commit                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| 88  | Members: an edit link in the Share dialog makes the people who open it editors; the owner sees and removes them; editors can open and save the project; the dashboard lists projects shared with you (and lets you leave one). Until build 91, two people saving the same project at once get the existing "changed somewhere else" choice                                                                                                                                                                    | `feat(collab): project members`     |
| 89  | Who's here: a private live channel per project that only members can join; the top bar shows who has the project open. Needs "Allow public access" turned off in Supabase's Realtime settings. Someone removed from a project can stay on its channel until their sign-in token renews (up to an hour); build 92b makes their editor close the project straight away                                                                                                                                          | `feat(collab): presence`            |
| 90  | Live cursors and selections: see each person's pointer on the canvas and what they have selected, in their colour                                                                                                                                                                                                                                                                                                                                                                                             | `feat(collab): live cursors`        |
| 91  | Live edits: an edit becomes small change messages, sent to everyone in the project and applied to their document. Only the person who made an edit saves it, and each save's time is passed on so the next person's save isn't refused                                                                                                                                                                                                                                                                        | `feat(collab): live edits`          |
| 92  | Staying in sync: undo and redo only reverse your own edits, never a teammate's. After joining or a dropped connection, the saved project is loaded again and your unsaved edits are put back on top; a newcomer is also sent everyone's unsaved edits. A save refused because a teammate just saved is tried again. The same property changed by two people at once ends up the same everywhere (the later stamp wins). Not done here: making a removed member leave the channel straight away (see build 89) | `feat(collab): stay in sync`        |
| 92b | Removed members: after the owner removes someone, their editor is told, checks with the database, and closes the project (the design stays open as a local copy, with a short dialog). The same happens when a save or a catch-up finds the project gone. A tampered browser could ignore the message and keep listening until its sign-in token renews (up to an hour), but it can't load or save the project                                                                                                | `feat(collab): removed members`     |
| 93  | Comments pinned to elements: a comment on the selected element (from the Comments button in the top bar, a pin on the canvas, or Comment in the right-click menu), replies one level deep, resolve and reopen, delete your own. A `project_comments` table only the owner and editors can read; a `comments` note on the live channel makes everyone reload the list. Cloud projects only; never undone or exported. Privacy policy updated                                                                   | `feat(collab): comments`            |
| 93b | Comments on local projects: the design on this device (no account needed) gets the same comments, pins and panel, as notes to yourself. Kept in this browser beside the design, never in the export; carried over as real comments when the design is first saved to the cloud                                                                                                                                                                                                                                | `feat(comments): local comments`    |
| 94  | Landing page and dashboard pass: the Teams section lists what shipped (live edits, invite links, comments, version history) and its example shows a comment pin; the dashboard's sign-in line says an account lets you edit together                                                                                                                                                                                                                                                                          | `feat(landing): collaboration pass` |

## Eighth sprint: AI prompt to UI

Phase 3 (see its decisions above). Numbering carries on from 95.

| #   | Build                                                                                                                                                                                                            | Commit                                |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| 95  | The AI's design format: a Zod schema Claude can be held to, and `designToDocument`, which checks an answer and turns it into a document. No AI calls yet                                                         | `feat(ai): design format`             |
| 96  | Claude client: Anthropic's TypeScript library, the prompt, and a place to paste, keep and remove your API key. Readable errors for a wrong key, no credit, a refusal or a cut-off answer. Privacy policy updated | `feat(ai): claude client and api key` |
| 97  | Generate: describe a screen, watch progress, cancel; the result goes into the design as one undo step                                                                                                            | `feat(ai): generate a screen`         |
| 98  | Edit selection with AI: send the selected elements and an instruction, and replace them with the answer as one undo step                                                                                         | `feat(ai): edit the selection`        |
| 99  | Landing page, README and feature list brought in line                                                                                                                                                            | `docs: ai prompt to ui`               |
