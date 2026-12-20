import type { UiDocument } from '../../model/types.ts'
import { createBuilder, FREDOKA, px, rgb, scale, WHITE } from './builder.ts'

// A daily reward calendar: seven day cards placed by a UIGridLayout. Days
// already claimed are dimmed, today's has a gold outline, and a Claim
// button sits under them. It's short enough to fit a phone held sideways
// (390 px tall). Placeholder shapes only, no game art.

const WINDOW = rgb(36, 26, 66)
const CARD = rgb(58, 44, 104)
const GOLD = rgb(255, 205, 70)
const GREEN = rgb(70, 200, 110)

/** Which day is today (counting from 1); the days before it are claimed. */
const TODAY = 4
const AMOUNTS = ['100', '150', '200', '300', '400', '500', '1,000']

export function createDailyRewardDocument(): UiDocument {
  const { root, add, modify, corner, round, document } =
    createBuilder('DailyRewardGui')

  const shell = add(root, 'Frame', 'Window', {
    AnchorPoint: { x: 0.5, y: 0.5 },
    Position: scale(0.5, 0.5),
    Size: px(800, 372),
    BackgroundColor3: WINDOW,
  })
  corner(shell, 24)
  modify(shell, 'UIStroke', { Color: GOLD, Thickness: 3 })

  add(shell, 'TextLabel', 'Title', {
    Position: px(0, 14),
    Size: scale(1, 0, 0, 42),
    BackgroundTransparency: 1,
    FontFace: FREDOKA,
    Text: 'Daily Rewards',
    TextColor3: GOLD,
    TextSize: 38,
  })
  add(shell, 'TextLabel', 'Subtitle', {
    Position: px(0, 56),
    Size: scale(1, 0, 0, 24),
    BackgroundTransparency: 1,
    Text: 'Come back every day for a bigger prize',
    TextColor3: rgb(200, 190, 235),
    TextSize: 20,
  })

  // ---- The seven days: 96 px cells with 10 px between them.
  const days = add(shell, 'Frame', 'Days', {
    AnchorPoint: { x: 0.5, y: 0 },
    Position: scale(0.5, 0, 0, 94),
    Size: px(732, 168),
    BackgroundTransparency: 1,
  })
  modify(days, 'UIGridLayout', {
    CellSize: { xs: 0, xo: 96, ys: 1, yo: 0 },
    CellPadding: { xs: 0, xo: 10, ys: 0, yo: 0 },
  })
  AMOUNTS.forEach((amount, index) => {
    const day = index + 1
    const claimed = day < TODAY
    const card = add(days, 'Frame', `Day${day}`, {
      BackgroundColor3: CARD,
      BackgroundTransparency: claimed ? 0.5 : 0,
      LayoutOrder: index,
    })
    corner(card, 14)
    if (day === TODAY) modify(card, 'UIStroke', { Color: GOLD, Thickness: 3 })
    add(card, 'TextLabel', 'DayLabel', {
      Position: px(0, 12),
      Size: scale(1, 0, 0, 22),
      BackgroundTransparency: 1,
      FontFace: FREDOKA,
      Text: `Day ${day}`,
      TextColor3: WHITE,
      TextSize: 18,
      TextTransparency: claimed ? 0.4 : 0,
    })
    const prize = add(card, 'Frame', 'Prize', {
      AnchorPoint: { x: 0.5, y: 0 },
      Position: scale(0.5, 0, 0, 42),
      // The last day's prize is the big one.
      Size: day === 7 ? px(72, 72) : px(60, 60),
      BackgroundColor3: day === 7 ? rgb(255, 120, 160) : GOLD,
      BackgroundTransparency: claimed ? 0.6 : 0,
    })
    round(prize)
    add(card, 'TextLabel', 'Amount', {
      AnchorPoint: { x: 0, y: 1 },
      Position: scale(0, 1, 0, -14),
      Size: scale(1, 0, 0, 24),
      BackgroundTransparency: 1,
      FontFace: FREDOKA,
      Text: claimed ? 'Claimed' : amount,
      TextColor3: claimed ? rgb(170, 160, 205) : WHITE,
      TextSize: claimed ? 16 : 22,
    })
  })

  const claim = add(shell, 'TextButton', 'ClaimButton', {
    AnchorPoint: { x: 0.5, y: 1 },
    Position: scale(0.5, 1, 0, -18),
    Size: px(260, 56),
    BackgroundColor3: GREEN,
    FontFace: FREDOKA,
    Text: 'Claim',
    TextColor3: WHITE,
    TextSize: 28,
  })
  corner(claim, 16)

  return document()
}
