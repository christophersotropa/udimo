# Udimo features

Everything Udimo does, in full. The [README](../README.md) has the short version.

**Design**

- **Studio-style editing.** Explorer tree with right-click insert and drag-to-reparent, a Properties panel with UDim2 fields, undo/redo, copy/paste, snapping and alignment guides, box select, dockable panels and a ⌘K command bar. Drag a corner to round it.
- **Responsive by design.** Preview on desktop, tablet and phone sizes, and convert pixel Offsets to Scale in one click.
- **The classes you actually use.** Frame, TextLabel, TextButton, TextBox, ImageLabel, ImageButton, ScrollingFrame and CanvasGroup, plus UICorner, UIStroke, UIGradient, UIPadding, UIListLayout (with flex), UIGridLayout, UIPageLayout, UIFlexItem, UIScale, UIAspectRatioConstraint, UISizeConstraint and UITextSizeConstraint.
- **Import from Studio.** Open an existing `.rbxmx` ScreenGui, edit it and export it again. Anything Udimo can't edit yet is listed, not silently dropped.

**Make it do things**

- **Logic without scripting.** A node graph, like Unreal's Blueprints: events (pressed, hovered, text submitted, when the UI starts, when the server says), actions (show, hide, set text or a property, tween, wait, tell the server through a RemoteEvent), branches, comparisons and variables. It compiles to a readable LocalScript, with a live code preview beside the graph.
- **Real images.** See a picture from your computer on the canvas while you design, or, with a linked Roblox account, the real picture for an image's asset ID. Upload a picture to your Roblox account from the editor, and its new asset ID is filled in.
- **Hover and press looks.** Give a button a hover and a pressed look in Properties and preview them on the canvas. The export tweens between them.
- **Keyframe animations.** A timeline under the canvas: a track per property, keyframes with Roblox's easing styles, scrub or play them on the canvas, then play them from the graph. They export as TweenService code.

**Export**

- **Real exports.** Download an `.rbxmx` model file, or copy a Luau script that builds the GUI with `Instance.new`. Either way you get a normal ScreenGui in StarterGui, with its logic and animations inside as a LocalScript.
- **Export checks.** Warnings for common problems before you export, like an image with no asset ID, text that will overflow on phones, or a logic node whose element was deleted.
- **No account.** Runs entirely in your browser and autosaves locally. Projects can be saved and reopened as `.json` files.
