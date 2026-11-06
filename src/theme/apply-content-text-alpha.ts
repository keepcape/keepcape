import { EventNames, type Reader } from '@foxycape/core/kernal'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { asReaderThemeProvider } from './ReaderThemeProvider'
import { clampContentTextColorAlpha } from './content-text-color'

export const applyReaderContentTextColorAlpha = async (
  source: Reader,
  alpha: number,
  match: (reader: Reader) => boolean,
) => {
  const next = clampContentTextColorAlpha(alpha)
  for (const reader of ReaderHub.readers) {
    if (reader.disposed || !match(reader)) {
      continue
    }
    const provider = asReaderThemeProvider(await reader.services.get('themeProvider'))
    if (!provider) {
      continue
    }
    provider.setContentTextColorAlpha(next)
    if (reader.loaded && reader.options.themeName) {
      await reader.changeTheme(reader.options.themeName)
    }
  }
  source.events.emit(EventNames.OptionsChange, 'contentTextColorAlpha')
}
