import { describe, expect, it } from 'vitest'
import { assetIdOf, toContentUri } from './assets.ts'

describe('assetIdOf', () => {
  it('reads the id from what the Image box can hold', () => {
    expect(assetIdOf('rbxassetid://16658221428')).toBe('16658221428')
    expect(assetIdOf('123')).toBe('123')
    expect(assetIdOf('https://create.roblox.com/store/asset/45/Coin')).toBe(
      '45',
    )
    expect(assetIdOf('http://www.roblox.com/asset/?id=67')).toBe('67')
  })

  it('is null when no Roblox asset is named', () => {
    expect(assetIdOf('')).toBeNull()
    expect(assetIdOf('rbxasset://textures/ui/GuiImagePlaceholder.png')).toBe(
      null,
    )
    expect(assetIdOf('https://evil.com/asset/?id=67')).toBeNull()
    expect(assetIdOf('rbxassetid://12abc')).toBeNull()
  })
})

describe('toContentUri', () => {
  it('turns a bare id into an rbxassetid URI', () => {
    expect(toContentUri(' 123456789 ')).toBe('rbxassetid://123456789')
  })

  it('takes the id from a Roblox website link', () => {
    expect(
      toContentUri('https://create.roblox.com/store/asset/123/Coin-Icon'),
    ).toBe('rbxassetid://123')
    expect(toContentUri('https://www.roblox.com/library/456/Gem')).toBe(
      'rbxassetid://456',
    )
  })

  it('leaves content URIs alone', () => {
    expect(toContentUri('rbxassetid://789')).toBe('rbxassetid://789')
    expect(toContentUri('rbxasset://textures/ui/GuiImagePlaceholder.png')).toBe(
      'rbxasset://textures/ui/GuiImagePlaceholder.png',
    )
  })

  it('does not trust links from other websites', () => {
    expect(toContentUri('https://evil.com/roblox.com/123')).toBe(
      'https://evil.com/roblox.com/123',
    )
  })

  it('keeps an empty box empty', () => {
    expect(toContentUri('   ')).toBe('')
  })
})
