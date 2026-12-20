import type { Reader } from '@foxycape/core/kernal'
import type { IKVStorage } from '@/storage/IKVStorage'
import { applyReaderTheme, resolveHostReaderThemeName, type ReaderThemePorts } from './apply-reader-theme'
import { asReaderThemeProvider } from './ReaderThemeProvider'

export type StoredThemeAlphaSource = {
  supports: (extension: string) => boolean
  readAlpha: (storage: IKVStorage) => Promise<number | undefined>
}

const themeAlphaSources: StoredThemeAlphaSource[] = []

export const registerStoredThemeAlpha = (source: StoredThemeAlphaSource) => {
  if (!themeAlphaSources.includes(source)) {
    themeAlphaSources.push(source)
  }
}

export const applyStoredReaderTheme = async (
  reader: Reader,
  extension: string,
  storage: IKVStorage,
  themePorts?: ReaderThemePorts,
) => {
  const source = [...themeAlphaSources].reverse().find((item) => item.supports(extension))
  const contentTextColorAlpha = source ? await source.readAlpha(storage) : undefined
  const themeName = resolveHostReaderThemeName(themePorts)
  const provider = asReaderThemeProvider(await reader.services.get('themeProvider'))
  const previousAlpha = provider?.getContentTextColorAlpha()
  provider?.setContentTextColorAlpha(contentTextColorAlpha)
  const overlayChanged = previousAlpha !== provider?.getContentTextColorAlpha()
  if (reader.loaded) {
    if (reader.options.themeName !== themeName || overlayChanged) {
      await reader.changeTheme(themeName)
    }
    return
  }
  await applyReaderTheme(reader, themeName)
}
