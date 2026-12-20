import type { UiDocument } from '../../model/types.ts'
import { createBuilder, FREDOKA, px, rgb, scale, WHITE } from './builder.ts'

// A heads-up display: the things that stay on screen while you play. A
// player card, two currencies, round menu buttons, a health bar and a
// hotbar, each pinned to its own edge with AnchorPoint so it stays put on
// any screen size. Placeholder shapes only, no game art.

const DARK = rgb(18, 22, 36)
const SLOT = rgb(30, 36, 58)
const GOLD = rgb(255, 205, 70)
const BLUE = rgb(80, 170, 255)

export function createHudDocument(): UiDocument {
  const { root, add, modify, corner, round, document } = createBuilder('HudGui')

  // ---- Top left: who you are, and your level.
  const player = add(root, 'Frame', 'PlayerCard', {
    Position: px(24, 24),
    Size: px(300, 84),
    BackgroundColor3: DARK,
    BackgroundTransparency: 0.2,
  })
  corner(player, 16)
  const avatar = add(player, 'Frame', 'Avatar', {
    Position: px(12, 12),
    Size: px(60, 60),
    BackgroundColor3: BLUE,
  })
  round(avatar)
  add(player, 'TextLabel', 'PlayerName', {
    Position: px(86, 12),
    Size: px(150, 28),
    BackgroundTransparency: 1,
    FontFace: FREDOKA,
    Text: 'Player',
    TextColor3: WHITE,
    TextSize: 24,
    TextXAlignment: 'Left',
  })
  add(player, 'TextLabel', 'Level', {
    AnchorPoint: { x: 1, y: 0 },
    Position: scale(1, 0, -14, 12),
    Size: px(60, 28),
    BackgroundTransparency: 1,
    FontFace: FREDOKA,
    Text: 'Lv 12',
    TextColor3: GOLD,
    TextSize: 20,
    TextXAlignment: 'Right',
  })
  // The experience bar: the fill is 60% of the track (Scale), so it stays
  // right however wide the card is.
  const xp = add(player, 'Frame', 'XpBar', {
    Position: px(86, 50),
    Size: px(200, 14),
    BackgroundColor3: SLOT,
  })
  round(xp)
  const xpFill = add(xp, 'Frame', 'Fill', {
    Size: scale(0.6, 1),
    BackgroundColor3: GOLD,
  })
  round(xpFill)

  // ---- Top right: two currencies, laid out from the right edge.
  const money = add(root, 'Frame', 'Currencies', {
    AnchorPoint: { x: 1, y: 0 },
    Position: scale(1, 0, -24, 24),
    Size: px(350, 48),
    BackgroundTransparency: 1,
  })
  modify(money, 'UIListLayout', {
    FillDirection: 'Horizontal',
    HorizontalAlignment: 'Right',
    Padding: { s: 0, o: 10 },
  })
  ;[
    { name: 'Coins', amount: '1,250', color: GOLD },
    { name: 'Gems', amount: '48', color: BLUE },
  ].forEach((currency, index) => {
    const pill = add(money, 'Frame', currency.name, {
      Size: px(170, 48),
      BackgroundColor3: DARK,
      BackgroundTransparency: 0.2,
      LayoutOrder: index,
    })
    round(pill)
    const icon = add(pill, 'Frame', 'Icon', {
      Position: px(8, 8),
      Size: px(32, 32),
      BackgroundColor3: currency.color,
    })
    round(icon)
    add(pill, 'TextLabel', 'Amount', {
      Position: px(48, 0),
      Size: scale(1, 1, -60, 0),
      BackgroundTransparency: 1,
      FontFace: FREDOKA,
      Text: currency.amount,
      TextColor3: WHITE,
      TextSize: 24,
    })
  })

  // ---- Right edge: round menu buttons, stacked.
  const menu = add(root, 'Frame', 'MenuButtons', {
    AnchorPoint: { x: 1, y: 0.5 },
    Position: scale(1, 0.5, -24, 0),
    Size: px(68, 232),
    BackgroundTransparency: 1,
  })
  modify(menu, 'UIListLayout', { Padding: { s: 0, o: 14 } })
  ;[
    { name: 'Shop', color: rgb(70, 200, 110) },
    { name: 'Pets', color: rgb(255, 140, 66) },
    { name: 'Settings', color: rgb(150, 120, 255) },
  ].forEach((item, index) => {
    const button = add(menu, 'TextButton', `${item.name}Button`, {
      Size: px(68, 68),
      BackgroundColor3: item.color,
      FontFace: FREDOKA,
      LayoutOrder: index,
      Text: item.name[0],
      TextColor3: WHITE,
      TextSize: 30,
    })
    round(button)
    modify(button, 'UIStroke', {
      Color: WHITE,
      Thickness: 3,
      ApplyStrokeMode: 'Border',
    })
  })

  // ---- Bottom left: health.
  const health = add(root, 'Frame', 'HealthBar', {
    AnchorPoint: { x: 0, y: 1 },
    Position: scale(0, 1, 24, -24),
    Size: px(300, 30),
    BackgroundColor3: DARK,
  })
  round(health)
  const healthFill = add(health, 'Frame', 'Fill', {
    Size: scale(0.72, 1),
    BackgroundColor3: rgb(230, 70, 80),
  })
  round(healthFill)
  add(health, 'TextLabel', 'Amount', {
    Size: scale(1, 1),
    BackgroundTransparency: 1,
    FontFace: FREDOKA,
    Text: '72 / 100',
    TextColor3: WHITE,
    TextSize: 18,
  })

  // ---- Bottom centre: the hotbar, five slots in a row.
  const hotbar = add(root, 'Frame', 'Hotbar', {
    AnchorPoint: { x: 0.5, y: 1 },
    Position: scale(0.5, 1, 0, -24),
    Size: px(400, 72),
    BackgroundTransparency: 1,
  })
  modify(hotbar, 'UIListLayout', {
    FillDirection: 'Horizontal',
    Padding: { s: 0, o: 10 },
  })
  for (let index = 0; index < 5; index++) {
    const slot = add(hotbar, 'Frame', `Slot${index + 1}`, {
      Size: px(72, 72),
      BackgroundColor3: SLOT,
      BackgroundTransparency: 0.1,
      LayoutOrder: index,
    })
    corner(slot, 14)
    // The first slot is the one in your hand: a gold outline.
    if (index === 0) modify(slot, 'UIStroke', { Color: GOLD, Thickness: 3 })
    add(slot, 'TextLabel', 'Key', {
      Position: px(8, 6),
      Size: px(16, 18),
      BackgroundTransparency: 1,
      FontFace: FREDOKA,
      Text: String(index + 1),
      TextColor3: WHITE,
      TextSize: 16,
    })
  }

  return document()
}
