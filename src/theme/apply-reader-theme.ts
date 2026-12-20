import type { Reader } from '@foxycape/core/kernal'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { DARK_THEME_NAME, DEFAULT_THEME_NAME, sanitizeThemeName } from './theme-catalog'

export type ReaderThemePorts = {
  settings: {
    appearance: {
      followSystemReaderTheme: boolean
      readerThemeName: string
    }
    getResolvedColorScheme: (osThemeName: string) => 'light' | 'dark'
  }
  device: {
    getOSThemeName: () => string
  }
}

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

export const resolveHostReaderThemeName = (ports?: ReaderThemePorts) => {
  if (!ports) {
    return DEFAULT_THEME_NAME
  }
  const { followSystemReaderTheme, readerThemeName } = ports.settings.appearance
  return resolveReaderThemeName(
    followSystemReaderTheme,
    readerThemeName,
    ports.settings.getResolvedColorScheme(ports.device.getOSThemeName()),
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
