import type { UiDocument } from '../../model/types.ts'
import { createPetInventoryDocument } from '../petInventory.ts'
import { createDailyRewardDocument } from './dailyReward.ts'
import { createHudDocument } from './hud.ts'
import { createSettingsDocument } from './settings.ts'
import { createShopDemo } from './shop.ts'

// The templates: finished example designs to start a new project from. The
// dashboard shows them as cards, and the editor's File menu lists them.
// Each `make` builds a fresh document, so two projects from one template
// never share anything.

export interface Template {
  /** Short and stable: it goes in the editor's address (/edit?new=shop). */
  id: string
  name: string
  /** One line on what's in it. */
  detail: string
  make: () => UiDocument
}

export const TEMPLATES: readonly Template[] = [
  {
    id: 'shop',
    name: 'Shop',
    detail: 'Tabs and a grid of item cards',
    make: createShopDemo,
  },
  {
    id: 'inventory',
    name: 'Pet Inventory',
    detail: 'A scrolling grid with a detail panel',
    make: createPetInventoryDocument,
  },
  {
    id: 'hud',
    name: 'HUD',
    detail: 'Health, currencies and a hotbar',
    make: createHudDocument,
  },
  {
    id: 'settings',
    name: 'Settings',
    detail: 'Switches, a slider and a Save button',
    make: createSettingsDocument,
  },
  {
    id: 'daily-reward',
    name: 'Daily Rewards',
    detail: 'A seven-day reward calendar',
    make: createDailyRewardDocument,
  },
]

/** The template with this id, or null when there's none. */
export function findTemplate(id: string): Template | null {
  return TEMPLATES.find((template) => template.id === id) ?? null
}
