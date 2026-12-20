import type { NodeId, UiDocument } from '../../model/types.ts'
import { createBuilder, FREDOKA, px, rgb, scale, WHITE } from './builder.ts'

// A settings window: a list of rows, each a label on the left and a control
// on the right (two switches, a slider and a two-way choice), with a Save
// button under them. The rows are placed by a UIListLayout. It's short
// enough to fit a phone held sideways (390 px tall). Placeholder shapes
// only, no game art.

const WINDOW = rgb(28, 32, 50)
const ROW = rgb(40, 46, 72)
const TRACK = rgb(22, 26, 42)
const GREEN = rgb(70, 200, 110)
const ACCENT = rgb(96, 150, 255)

export function createSettingsDocument(): UiDocument {
  const { root, add, modify, corner, round, document } =
    createBuilder('SettingsGui')

  const shell = add(root, 'Frame', 'Window', {
    AnchorPoint: { x: 0.5, y: 0.5 },
    Position: scale(0.5, 0.5),
    Size: px(560, 372),
    BackgroundColor3: WINDOW,
  })
  corner(shell, 20)
  modify(shell, 'UIStroke', { Color: ACCENT, Thickness: 3 })

  add(shell, 'TextLabel', 'Title', {
    Position: px(28, 14),
    Size: px(200, 40),
    BackgroundTransparency: 1,
    FontFace: FREDOKA,
    Text: 'Settings',
    TextColor3: WHITE,
    TextSize: 32,
    TextXAlignment: 'Left',
  })
  const close = add(shell, 'TextButton', 'CloseButton', {
    AnchorPoint: { x: 1, y: 0 },
    Position: scale(1, 0, -20, 14),
    Size: px(40, 40),
    BackgroundColor3: rgb(232, 72, 85),
    FontFace: FREDOKA,
    Text: 'X',
    TextColor3: WHITE,
    TextSize: 22,
  })
  corner(close, 12)

  // ---- The rows.
  const rows = add(shell, 'Frame', 'Rows', {
    Position: px(28, 66),
    Size: scale(1, 0, -56, 222),
    BackgroundTransparency: 1,
  })
  modify(rows, 'UIListLayout', { Padding: { s: 0, o: 10 } })

  // One row: a rounded strip with its label. Returns the row, so the
  // caller can put a control on its right.
  function row(label: string, index: number): NodeId {
    const strip = add(rows, 'Frame', `${label}Row`, {
      Size: scale(1, 0, 0, 48),
      BackgroundColor3: ROW,
      LayoutOrder: index,
    })
    corner(strip, 14)
    add(strip, 'TextLabel', 'Label', {
      Position: px(18, 0),
      Size: scale(0.5, 1, -18, 0),
      BackgroundTransparency: 1,
      FontFace: FREDOKA,
      Text: label,
      TextColor3: WHITE,
      TextSize: 22,
      TextXAlignment: 'Left',
    })
    return strip
  }

  // A switch: a pill with a round knob, on the right when it's on.
  function toggle(parent: NodeId, on: boolean) {
    const pill = add(parent, 'TextButton', 'Toggle', {
      AnchorPoint: { x: 1, y: 0.5 },
      Position: scale(1, 0.5, -16, 0),
      Size: px(64, 32),
      BackgroundColor3: on ? GREEN : TRACK,
      Text: '',
    })
    round(pill)
    const knob = add(pill, 'Frame', 'Knob', {
      AnchorPoint: { x: on ? 1 : 0, y: 0.5 },
      Position: scale(on ? 1 : 0, 0.5, on ? -4 : 4, 0),
      Size: px(24, 24),
      BackgroundColor3: WHITE,
    })
    round(knob)
  }

  toggle(row('Music', 0), true)
  toggle(row('Sound effects', 1), false)

  // A slider: the fill is 60% of the track, with the knob at its end.
  const volume = row('Volume', 2)
  const track = add(volume, 'Frame', 'Slider', {
    AnchorPoint: { x: 1, y: 0.5 },
    Position: scale(1, 0.5, -20, 0),
    Size: px(200, 10),
    BackgroundColor3: TRACK,
  })
  round(track)
  const fill = add(track, 'Frame', 'Fill', {
    Size: scale(0.6, 1),
    BackgroundColor3: ACCENT,
  })
  round(fill)
  const knob = add(track, 'Frame', 'Knob', {
    AnchorPoint: { x: 0.5, y: 0.5 },
    Position: scale(0.6, 0.5),
    Size: px(24, 24),
    BackgroundColor3: WHITE,
  })
  round(knob)

  // A two-way choice: the chosen side is filled.
  const graphics = row('Graphics', 3)
  const choice = add(graphics, 'Frame', 'Choice', {
    AnchorPoint: { x: 1, y: 0.5 },
    Position: scale(1, 0.5, -16, 0),
    Size: px(180, 36),
    BackgroundColor3: TRACK,
  })
  corner(choice, 10)
  ;['Low', 'High'].forEach((label, index) => {
    const chosen = index === 1
    const option = add(choice, 'TextButton', `${label}Option`, {
      Position: scale(index * 0.5, 0, 3, 3),
      Size: scale(0.5, 1, -6, -6),
      BackgroundColor3: ACCENT,
      BackgroundTransparency: chosen ? 0 : 1,
      FontFace: FREDOKA,
      Text: label,
      TextColor3: WHITE,
      TextSize: 18,
    })
    corner(option, 8)
  })

  // ---- Save, pinned to the bottom edge.
  const save = add(shell, 'TextButton', 'SaveButton', {
    AnchorPoint: { x: 0.5, y: 1 },
    Position: scale(0.5, 1, 0, -18),
    Size: scale(1, 0, -56, 50),
    BackgroundColor3: GREEN,
    FontFace: FREDOKA,
    Text: 'Save',
    TextColor3: WHITE,
    TextSize: 26,
  })
  corner(save, 14)

  return document()
}
