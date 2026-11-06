import { Theme, type ColorMode } from '@foxycape/core/kernal'
import themeJson from './themes.json'

/**
 * Content-area theme colors for {@link Theme} / iframe / PDF remap.
 * Reader chrome Tailwind tokens live separately in reader-theme.css.
 */
export type ThemeDefinition = {
  name: string
  title: string
  colorMode: ColorMode
  isDefault?: boolean
  enabled?: boolean
  themeRepresentativeColor?: string
  readerBackground: string
  contentBackground: string
  contentTextColor: string
  codeblockBackgroundColor: string
  gotoTargetAnimationColor?: string
  selectionBackground?: string
  selectionColor?: string
  columnRuleColor?: string
  textAccentColor: string
  textMutedColor: string
  borderColor: string
  scrollbarThumbColor: string
  scrollbarThumbHoverColor?: string
  scrollbarTrackColor: string
}

export type ThemeColorMode = ColorMode

export type ThemeCatalogEntry = {
  name: string
  title: string
  colorMode: ThemeColorMode
}

const definitions = (themeJson as ThemeDefinition[]).filter((item) => item.enabled !== false)

export const THEME_CATALOG: ThemeCatalogEntry[] = definitions.map((item) => ({
  name: item.name,
  title: item.title,
  colorMode: item.colorMode,
}))

export const DEFAULT_THEME_NAME =
  definitions.find((item) => item.isDefault)?.name ?? definitions[0]?.name ?? 'default'

export const DARK_THEME_NAME = 'dark'

export const hasTheme = (name: string) => THEME_CATALOG.some((theme) => theme.name === name)

export const sanitizeThemeName = (value: unknown) => {
  if (typeof value !== 'string' || !hasTheme(value)) {
    return DEFAULT_THEME_NAME
  }
  return value
}

export const pickFormatThemeName = (value: unknown) => {
  if (typeof value !== 'string') {
    return undefined
  }
  const themeName = sanitizeThemeName(value)
  if (themeName === DEFAULT_THEME_NAME) {
    return undefined
  }
  return themeName
}

export const getThemeDefinition = (name: string) => {
  return definitions.find((item) => item.name === name)
    ?? definitions.find((item) => item.isDefault)
    ?? definitions[0]
}

export const buildTheme = (definition: ThemeDefinition) => {
  const theme = new Theme()
  theme.name = definition.name
  theme.title = definition.title
  theme.colorMode = definition.colorMode
  theme.isDefault = definition.isDefault ?? false
  theme.enabled = definition.enabled ?? true
  if (definition.themeRepresentativeColor) {
    theme.themeRepresentativeColor = definition.themeRepresentativeColor
  }
  theme.readerBackground = definition.readerBackground
  theme.contentBackground = definition.contentBackground
  theme.contentTextColor = definition.contentTextColor
  theme.codeblockBackgroundColor = definition.codeblockBackgroundColor
  theme.textAccentColor = definition.textAccentColor
  theme.textMutedColor = definition.textMutedColor
  theme.borderColor = definition.borderColor
  theme.scrollbarThumbColor = definition.scrollbarThumbColor
  theme.scrollbarTrackColor = definition.scrollbarTrackColor
  theme.scrollbarThumbHoverColor = definition.scrollbarThumbHoverColor ?? theme.scrollbarThumbHoverColor
  if (definition.gotoTargetAnimationColor) {
    theme.gotoTargetAnimationColor = definition.gotoTargetAnimationColor
  }
  if (definition.selectionBackground) {
    theme.selectionBackground = definition.selectionBackground
  }
  if (definition.selectionColor) {
    theme.selectionColor = definition.selectionColor
  }
  if (definition.columnRuleColor) {
    theme.columnRuleColor = definition.columnRuleColor
  }
  return theme
}

const themesByName = new Map(
  definitions.map((definition) => [definition.name, buildTheme(definition)] as const),
)

export const getBuiltTheme = (name: string) => {
  return themesByName.get(name)
    ?? themesByName.get(getThemeDefinition(name)?.name ?? '')
    ?? new Theme()
}

export const listBuiltThemes = () => [...themesByName.values()]

export const isReaderThemeDark = (name: string) => getBuiltTheme(name).colorMode === 'dark'
