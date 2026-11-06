import { Font } from '@foxycape/core/kernal'
import { FontLoader } from '@/services/font/FontLoader'

type ChromeFont = {
  fontId: string
  displayName: string
}

const toErrorMessage = (error: unknown) => {
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}

export class ExtensionFontLoader extends FontLoader {
  override get supportLocalFonts(): boolean {
    return typeof chrome !== 'undefined' && typeof chrome.fontSettings?.getFontList === 'function'
  }

  override async loadLocalFonts(showMessageWhenFail: boolean): Promise<boolean> {
    if (this.hasLoadedLocalFontsFlag) {
      return true
    }
    try {
      if (!this.supportLocalFonts) {
        return false
      }
      const localFonts = (await chrome.fontSettings.getFontList()) as ChromeFont[]
      const regularFonts: Font[] = []
      for (const localFont of localFonts) {
        const font = new Font(localFont.fontId, localFont.fontId, localFont.displayName, ['*'])
        font.family = this.formatFontFamily(font.family)
        font.isSystemFont = true
        font.source = 'system'
        font.postscriptName = localFont.fontId
        regularFonts.push(font)
      }
      this.addFonts(regularFonts)
      this.hasLoadedLocalFontsFlag = true
      this.notifyChange()
      return true
    } catch (error) {
      if (showMessageWhenFail) {
        this.dependencies.notifier.error(toErrorMessage(error))
      }
      return false
    }
  }
}
