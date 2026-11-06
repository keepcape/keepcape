import { ThemeCssKeys } from '@foxycape/core/kernal'
import { describe, expect, it } from 'vitest'
import { buildTheme, DEFAULT_THEME_NAME, getBuiltTheme, hasTheme, THEME_CATALOG } from '@/theme/theme-catalog'
import themeJson from '@/theme/themes.json'

describe('theme catalog', () => {
  it('keeps JSON fields aligned with Theme CSS keys', () => {
    const dropped = new Set([
      'name',
      'title',
      'colorMode',
      'isDefault',
      'enabled',
      'themeRepresentativeColor',
    ])
    const cssKeys = new Set<string>(ThemeCssKeys)
    for (const theme of themeJson) {
      for (const key of Object.keys(theme)) {
        if (dropped.has(key)) {
          continue
        }
        expect(cssKeys.has(key), `${theme.name}.${key} is not a Theme CSS key`).toBe(true)
      }
    }
  })

  it('builds the default and dark themes used by the reader', () => {
    expect(DEFAULT_THEME_NAME).toBe('default')
    expect(hasTheme('default')).toBe(true)
    expect(hasTheme('dark')).toBe(true)
    expect(hasTheme('sepia')).toBe(false)
    expect(THEME_CATALOG.some((item) => item.name === 'blue')).toBe(true)

    const dark = getBuiltTheme('dark')
    expect(dark.colorMode).toBe('dark')
    expect(dark.readerBackground).toBe('#0f1112')
    expect(dark.scrollbarThumbColor).toBe('#555')

    const fallback = getBuiltTheme('unknown-theme')
    expect(fallback.name).toBe('default')
  })

  it('maps a definition onto Theme without leftover chrome-only fields', () => {
    const theme = buildTheme({
      name: 'probe',
      title: 'Probe',
      colorMode: 'other',
      textAccentColor: '#123456',
      textMutedColor: '#999',
      readerBackground: '#eee',
      contentBackground: '#fff',
      contentTextColor: '#111',
      codeblockBackgroundColor: '#f5f5f5',
      borderColor: '#ddd',
      scrollbarThumbColor: '#777',
      scrollbarTrackColor: '#f1f1f1',
    })
    expect(theme.textAccentColor).toBe('#123456')
    expect(theme).not.toHaveProperty('primaryColor')
    expect(theme).not.toHaveProperty('extraStyles')
  })
})
