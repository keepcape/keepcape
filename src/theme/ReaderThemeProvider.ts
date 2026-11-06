import type { IThemeProvider, Theme } from '@foxycape/core/kernal'
import {
  cloneTheme,
  pickContentTextColorAlpha,
  withCssColorAlpha,
} from './content-text-color'
import { getBuiltTheme, listBuiltThemes } from './theme-catalog'

export class ReaderThemeProvider implements IThemeProvider {
  private contentTextColorAlpha: number | undefined

  constructor(private readonly resolveThemeName: () => string) {}

  async initialize() {
    // Theme JSON is bundled with the catalog.
  }

  getContentTextColorAlpha = () => this.contentTextColorAlpha

  setContentTextColorAlpha = (alpha?: number) => {
    this.contentTextColorAlpha = pickContentTextColorAlpha(alpha)
  }

  getThemes = () => listBuiltThemes()

  getTheme = (themeName: string) => this.withOverlay(getBuiltTheme(themeName))

  getCurrentTheme = () => this.withOverlay(getBuiltTheme(this.resolveThemeName()))

  async dispose() {
    // Catalog is module-scoped and shared across readers.
  }

  private withOverlay = (theme: Theme) => {
    if (theme.colorMode !== 'dark' || this.contentTextColorAlpha == null) {
      return theme
    }
    const next = cloneTheme(theme)
    next.contentTextColor = withCssColorAlpha(theme.contentTextColor, this.contentTextColorAlpha)
    return next
  }
}

export const asReaderThemeProvider = (value: unknown) => {
  return value instanceof ReaderThemeProvider ? value : undefined
}
