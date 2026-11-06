import type { Reader } from '@foxycape/core/kernal'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { getHostContext, hasHostContext } from '@/hostContext'
import { DARK_THEME_NAME, DEFAULT_THEME_NAME, sanitizeThemeName } from './theme-catalog'

export const resolveReaderThemeName = (
  followSystem: boolean,
  storedName: string,
  appScheme: 'light' | 'dark',
) => {
  if (followSystem) {
    return appScheme === 'dark' ? DARK_THEME_NAME : DEFAULT_THEME_NAME
  }
  return sanitizeThemeName(storedName)
}

export const resolveHostReaderThemeName = () => {
  if (!hasHostContext()) {
    return DEFAULT_THEME_NAME
  }
  const context = getHostContext()
  const { followSystemReaderTheme, readerThemeName } = context.settings.appearance
  return resolveReaderThemeName(
    followSystemReaderTheme,
    readerThemeName,
    context.settings.getResolvedColorScheme(context.device.getOSThemeName()),
  )
}

export const applyReaderTheme = async (reader: Reader, themeName: string) => {
  const next = sanitizeThemeName(themeName)
  if (reader.disposed) {
    return
  }
  if (reader.loaded) {
    if (reader.options.themeName !== next) {
      await reader.changeTheme(next)
    }
    return
  }
  reader.options.themeName = next
}

export const applyReaderThemeToAll = async (themeName: string) => {
  const next = sanitizeThemeName(themeName)
  for (const reader of ReaderHub.readers) {
    await applyReaderTheme(reader, next)
  }
}
