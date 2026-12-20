import { color3FromRgb } from '../../lib/color.ts'
import type { FontFace } from '../../model/fonts.ts'
import type { NodeId, UiDocument } from '../../model/types.ts'
import { createDocumentStore } from '../../store/documentStore.ts'

// The Shop template, and the shop on the landing page. The landing page
// draws the same design by hand in HTML (index.html, landing.css) so it
// loads without the editor's code; this file is the source of truth for
// it. The numbers and code samples the page shows come from exporting this
// document, and landing/demoDocument.test.ts fails if the two drift apart.
//
// Plain placeholder shapes, no game art. Built with a throwaway store, so it
// follows the same rules as any edit (like app/sampleDocument.ts).

const FREDOKA: FontFace = { family: 'FredokaOne', weight: 'Regular' }
const WHITE = color3FromRgb(255, 255, 255)
const GOLD = color3FromRgb(255, 214, 74)

/** The four things for sale: name, rarity, price and the icon's colour. */
export const DEMO_ITEMS = [
  { name: 'Fox', rarity: 'Common', price: '250', color: [255, 140, 66] },
  { name: 'Slime', rarity: 'Rare', price: '900', color: [70, 190, 250] },
  { name: 'Dragon', rarity: 'Epic', price: '2,400', color: [170, 110, 255] },
  {
    name: 'Phoenix',
    rarity: 'Legendary',
    price: '9,999',
    color: [255, 100, 140],
  },
] as const

export function createShopDemo(): UiDocument {
  const store = createDocumentStore()
  const { addNode, renameNode, addModifier, updateModifier } = store.getState()
  const rootId = store.getState().document.rootId
  renameNode(rootId, 'ShopGui')

  // Adds an element and names it, in one step.
  function add(
    parent: NodeId,
    className: Parameters<typeof addNode>[1],
    name: string,
    props: Parameters<typeof addNode>[2],
  ): NodeId {
    const id = addNode(parent, className, props)
    renameNode(id, name)
    return id
  }
  function corner(id: NodeId, pixels: number) {
    addModifier(id, 'UICorner')
    updateModifier(id, 'UICorner', { CornerRadius: { s: 0, o: pixels } })
  }

  // The coin counter: a pill in the top-left corner, in Offset (pixels).
  const coins = add(rootId, 'Frame', 'Coins', {
    Position: { xs: 0, xo: 24, ys: 0, yo: 24 },
    Size: { xs: 0, xo: 190, ys: 0, yo: 52 },
    BackgroundColor3: color3FromRgb(22, 18, 48),
  })
  corner(coins, 26)
  addModifier(coins, 'UIStroke')
  updateModifier(coins, 'UIStroke', { Color: GOLD, Thickness: 2 })
  const coinIcon = add(coins, 'Frame', 'Icon', {
    Position: { xs: 0, xo: 8, ys: 0, yo: 8 },
    Size: { xs: 0, xo: 36, ys: 0, yo: 36 },
    BackgroundColor3: GOLD,
  })
  corner(coinIcon, 18)
  add(coins, 'TextLabel', 'Amount', {
    Position: { xs: 0, xo: 52, ys: 0, yo: 0 },
    Size: { xs: 1, xo: -64, ys: 1, yo: 0 },
    BackgroundTransparency: 1,
    FontFace: FREDOKA,
    Text: '1,250',
    TextColor3: WHITE,
    TextSize: 26,
  })

  // The window: 60% × 65% of the screen (Scale), centred with AnchorPoint.
  const shop = add(rootId, 'Frame', 'Window', {
    AnchorPoint: { x: 0.5, y: 0.5 },
    Position: { xs: 0.5, xo: 0, ys: 0.5, yo: 0 },
    Size: { xs: 0.6, xo: 0, ys: 0.65, yo: 0 },
    BackgroundColor3: color3FromRgb(34, 28, 72),
  })
  corner(shop, 24)
  // On a big screen 60% is wider than four cards need, so the window stops
  // growing at the size that fits them.
  addModifier(shop, 'UISizeConstraint')
  updateModifier(shop, 'UISizeConstraint', { MaxSize: { x: 768, y: 452 } })
  addModifier(shop, 'UIStroke')
  updateModifier(shop, 'UIStroke', {
    Color: color3FromRgb(126, 108, 255),
    Thickness: 3,
  })
  // A gradient multiplies the background: full colour at the top, a little
  // darker at the bottom.
  addModifier(shop, 'UIGradient')
  updateModifier(shop, 'UIGradient', {
    Color: [
      { time: 0, color: WHITE },
      { time: 1, color: color3FromRgb(190, 180, 255) },
    ],
    Rotation: 90,
  })

  add(shop, 'TextLabel', 'Title', {
    Position: { xs: 0, xo: 28, ys: 0, yo: 14 },
    Size: { xs: 0, xo: 160, ys: 0, yo: 56 },
    BackgroundTransparency: 1,
    FontFace: FREDOKA,
    Text: 'SHOP',
    TextColor3: GOLD,
    TextSize: 44,
  })
  const close = add(shop, 'TextButton', 'CloseButton', {
    AnchorPoint: { x: 1, y: 0 },
    Position: { xs: 1, xo: -20, ys: 0, yo: 18 },
    Size: { xs: 0, xo: 48, ys: 0, yo: 48 },
    BackgroundColor3: color3FromRgb(232, 72, 85),
    FontFace: FREDOKA,
    Text: 'X',
    TextColor3: WHITE,
    TextSize: 28,
  })
  corner(close, 12)

  // The tabs: a row laid out by a UIListLayout.
  const tabs = add(shop, 'Frame', 'Tabs', {
    Position: { xs: 0, xo: 28, ys: 0, yo: 84 },
    Size: { xs: 1, xo: -56, ys: 0, yo: 44 },
    BackgroundTransparency: 1,
  })
  addModifier(tabs, 'UIListLayout')
  updateModifier(tabs, 'UIListLayout', {
    FillDirection: 'Horizontal',
    Padding: { s: 0, o: 10 },
  })
  ;['Pets', 'Gear', 'Boosts'].forEach((label, index) => {
    const active = index === 0
    const tab = add(tabs, 'TextButton', `${label}Tab`, {
      Size: { xs: 0, xo: 120, ys: 1, yo: 0 },
      BackgroundColor3: active ? GOLD : color3FromRgb(58, 50, 116),
      FontFace: FREDOKA,
      LayoutOrder: index,
      Text: label,
      TextColor3: active ? color3FromRgb(40, 30, 10) : WHITE,
      TextSize: 22,
    })
    corner(tab, 22)
  })

  // The items: four cards placed by a UIGridLayout.
  const items = add(shop, 'Frame', 'Items', {
    Position: { xs: 0, xo: 28, ys: 0, yo: 146 },
    Size: { xs: 1, xo: -56, ys: 1, yo: -170 },
    BackgroundTransparency: 1,
  })
  addModifier(items, 'UIGridLayout')
  updateModifier(items, 'UIGridLayout', {
    CellSize: { xs: 0, xo: 166, ys: 1, yo: 0 },
    CellPadding: { xs: 0, xo: 16, ys: 0, yo: 0 },
  })
  DEMO_ITEMS.forEach((item, index) => {
    const [r, g, b] = item.color
    const card = add(items, 'Frame', `${item.name}Card`, {
      BackgroundColor3: color3FromRgb(52, 44, 108),
      LayoutOrder: index,
    })
    corner(card, 16)
    // The last card is the featured one: a gold outline.
    if (index === DEMO_ITEMS.length - 1) {
      addModifier(card, 'UIStroke')
      updateModifier(card, 'UIStroke', { Color: GOLD, Thickness: 3 })
    }
    const icon = add(card, 'Frame', 'Icon', {
      AnchorPoint: { x: 0.5, y: 0 },
      Position: { xs: 0.5, xo: 0, ys: 0, yo: 18 },
      Size: { xs: 0, xo: 110, ys: 0, yo: 110 },
      BackgroundColor3: color3FromRgb(r, g, b),
    })
    corner(icon, 28)
    add(card, 'TextLabel', 'ItemName', {
      Position: { xs: 0, xo: 0, ys: 0, yo: 138 },
      Size: { xs: 1, xo: 0, ys: 0, yo: 30 },
      BackgroundTransparency: 1,
      FontFace: FREDOKA,
      Text: item.name,
      TextColor3: WHITE,
      TextSize: 22,
    })
    add(card, 'TextLabel', 'Rarity', {
      Position: { xs: 0, xo: 0, ys: 0, yo: 168 },
      Size: { xs: 1, xo: 0, ys: 0, yo: 22 },
      BackgroundTransparency: 1,
      Text: item.rarity,
      TextColor3: color3FromRgb(r, g, b),
      TextSize: 18,
    })
    // Scale + Offset: as wide as the card less 14 pixels a side, pinned 14
    // pixels above its bottom edge.
    const buy = add(card, 'TextButton', 'BuyButton', {
      AnchorPoint: { x: 0.5, y: 1 },
      Position: { xs: 0.5, xo: 0, ys: 1, yo: -14 },
      Size: { xs: 1, xo: -28, ys: 0, yo: 48 },
      BackgroundColor3: color3FromRgb(64, 196, 110),
      FontFace: FREDOKA,
      Text: item.price,
      TextColor3: WHITE,
      TextSize: 24,
    })
    corner(buy, 12)
  })

  return store.getState().document
}
