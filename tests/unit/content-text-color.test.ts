import { describe, expect, it } from 'vitest'
import { getBuiltTheme } from '@/theme/theme-catalog'
import {
  clampContentTextColorAlpha,
  getDefaultContentTextColorAlpha,
  parseCssColorAlpha,
  pickContentTextColorAlpha,
  withCssColorAlpha,
} from '@/theme/content-text-color'
import { ReaderThemeProvider } from '@/theme/ReaderThemeProvider'

describe('content text color alpha', () => {
  it('reads the dark catalog alpha as the default', () => {
    expect(getDefaultContentTextColorAlpha()).toBe(0.76)
    expect(parseCssColorAlpha('rgba(255,255,255,0.76)')).toBe(0.76)
  })

  it('omits the catalog default so it is not persisted', () => {
    expect(pickContentTextColorAlpha(0.76)).toBeUndefined()
    expect(pickContentTextColorAlpha(0.5)).toBe(0.5)
    expect(pickContentTextColorAlpha(0.2)).toBe(0.3)
    expect(clampContentTextColorAlpha(1.4)).toBe(1)
  })

  it('keeps the original rgb when forcing alpha', () => {
    expect(withCssColorAlpha('rgba(255,255,255,0.76)', 0.4)).toBe('rgba(255, 255, 255, 0.4)')
  })
})

describe('ReaderThemeProvider overlay', () => {
  it('clones the dark catalog theme instead of mutating it', () => {
    const provider = new ReaderThemeProvider(() => 'dark')
    const catalog = getBuiltTheme('dark')
    const original = catalog.contentTextColor
    provider.setContentTextColorAlpha(0.4)
    const overlaid = provider.getCurrentTheme()
    expect(overlaid.contentTextColor).toBe('rgba(255, 255, 255, 0.4)')
    expect(catalog.contentTextColor).toBe(original)
    expect(overlaid).not.toBe(catalog)
  })

  it('does not overlay light themes', () => {
    const provider = new ReaderThemeProvider(() => 'default')
    provider.setContentTextColorAlpha(0.4)
    expect(provider.getCurrentTheme()).toBe(getBuiltTheme('default'))
  })
})
