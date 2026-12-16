import { Font, type IDevice, type IFontLoader, type ILocale, type INotifier } from '@foxycape/core/kernal'
import { getExtension } from '@foxycape/core/kernal/common/path'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { getCurrentBaseUrl } from '@foxycape/core/kernal/common/url'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import { ContentCssVariables } from '@foxycape/core/mediaTypes/html/renderer/style/ContentCssVariables'
import { sanitizeFileName, type IFileVisitor } from '@/fileVisitor'
import type { IKVStorage } from '@/storage/IKVStorage'
import {
  deleteImportedFontRecord,
  fontFromRecord,
  loadImportedFontRecords,
  saveImportedFontRecord,
} from './fontStorage'
import { parseFontFamilyName } from './parseFontFamilyName'
import type { IFontActivator } from './IFontActivator'
import { formatFontFamily } from './fontFamily'
import { IMPORTED_FONT_DIR } from './importedFontDir'

type LocalFontData = {
  family: string
  fullName: string
  style: string
  postscriptName?: string
  blob?: () => Promise<Blob>
}

type QueryLocalFontsWindow = Window & {
  queryLocalFonts?: () => Promise<LocalFontData[]>
}

export type FontLoaderDependencies = {
  notifier: Pick<INotifier, 'error'>
  locale: ILocale
  device: IDevice
  storage: IKVStorage
  fileVisitor: IFileVisitor
  fontActivator: IFontActivator
}

const IMPORTED_EXTENSIONS = ['.ttf', '.otf']

const toErrorMessage = (error: unknown) => {
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}

export class FontLoader implements IFontLoader {
  private initFonts = false
  protected hasLoadedLocalFontsFlag = false
  private readonly fonts = new Map<string, Font>()
  private readonly localFontBlobs = new Map<string, LocalFontData>()
  private readonly listeners = new Set<() => void>()

  constructor(protected readonly dependencies: FontLoaderDependencies) {}

  get supportLocalFonts(): boolean {
    return typeof window !== 'undefined' && 'queryLocalFonts' in window
  }

  get hasLoadedLocalFonts(): boolean {
    return this.hasLoadedLocalFontsFlag
  }

  async initialize(): Promise<void> {
    if (this.initFonts) {
      return
    }
    this.addFont(this.getDefaultFont())
    await this.restoreImportedFonts()
    this.initFonts = true
  }

  async reload(): Promise<void> {
    this.fonts.clear()
    this.clearLocalFontBlobs()
    this.initFonts = false
    this.hasLoadedLocalFontsFlag = false
    await this.initialize()
    this.notifyChange()
  }

  hasLocalFontBlob(name: string): boolean {
    return this.localFontBlobs.has(name)
  }

  async readLocalFontBlob(name: string): Promise<Blob | undefined> {
    const source = this.localFontBlobs.get(name)
    if (!source?.blob) {
      return undefined
    }
    return source.blob()
  }

  async loadLocalFonts(showMessageWhenFail: boolean): Promise<boolean> {
    if (this.hasLoadedLocalFontsFlag) {
      return true
    }
    const { notifier, locale } = this.dependencies
    try {
      const queryLocalFonts = (window as QueryLocalFontsWindow).queryLocalFonts
      if (!queryLocalFonts) {
        return false
      }
      const localFonts = await queryLocalFonts()
      if (localFonts.length == 0) {
        if (showMessageWhenFail) {
          let baseUrl = ''
          try {
            baseUrl = getCurrentBaseUrl()
          } catch {
            baseUrl = ''
          }
          notifier.error(
            locale.getText(
              'reader.localFontsDenied',
              'You have refused to allow the application to load system fonts. Please enter chrome://settings/content/localFonts in the address bar, then remove this URL ({url}) from the disallowed list',
              { url: baseUrl },
            ),
            { duration: 10000 },
          )
        }
        return false
      }
      const regularFonts: Font[] = []
      for (const localFont of localFonts) {
        if (localFont.style == 'Regular' || localFont.style == 'regular') {
          const font = new Font(localFont.family, localFont.family, localFont.fullName, ['*'])
          font.family = this.formatFontFamily(font.family)
          font.isSystemFont = true
          font.source = 'system'
          font.postscriptName = localFont.postscriptName
          regularFonts.push(font)
          if (typeof localFont.blob === 'function') {
            this.localFontBlobs.set(font.name, localFont)
          }
        }
      }
      this.addFonts(regularFonts)
      this.hasLoadedLocalFontsFlag = true
      this.notifyChange()
      return true
    } catch (error) {
      if (showMessageWhenFail) {
        notifier.error(toErrorMessage(error))
      }
      return false
    }
  }

  async removeLocalFonts(): Promise<void> {
    const fonts = await this.getFonts()
    this.removeFonts(fonts.filter((font) => font.source === 'system' || font.isSystemFont), false)
    this.clearLocalFontBlobs()
    this.hasLoadedLocalFontsFlag = false
    this.notifyChange()
  }

  async getFonts(language?: string): Promise<Font[]> {
    try {
      await this.initialize()
      const currentFonts = Array.from(this.fonts.values())
      const os = this.dependencies.device.getOS(true).toLowerCase()
      const filteredFonts = currentFonts.filter((font) => this.matchesOs(font, os))
      if (language) {
        return filteredFonts.filter((font) => this.matchesLanguage(font, language))
      }
      return filteredFonts
    } catch (error) {
      console.warn('load fonts fail. error:', toErrorMessage(error))
      this.addFont(this.getDefaultFont())
      return []
    }
  }

  async getFont(name: string): Promise<Font> {
    await this.initialize()
    const font = this.fonts.get(name)
    if (font) {
      return font
    }
    const unwrapped = unwrapFamily(name)
    for (const value of this.fonts.values()) {
      if (value.family == name || unwrapFamily(value.family) == unwrapped) {
        return value
      }
    }
    return this.getDefaultFont()
  }

  addFont(font: Font): void {
    const { locale } = this.dependencies
    if (isNullOrWhiteSpace(font.name)) {
      console.error(locale.getText('reader.fontInvalidName', 'Font name is empty'))
      return
    }
    if (isNullOrWhiteSpace(font.family)) {
      console.error(locale.getText('reader.fontInvalidFamily', 'Font family is empty'))
      return
    }
    if (!font.source) {
      if (font.isDefault) {
        font.source = 'default'
      } else if (font.isSystemFont) {
        font.source = 'system'
      } else if (font.cssApiUrl) {
        font.source = 'google'
      } else if (font.opfsPath) {
        font.source = 'imported'
      }
    }
    this.fonts.set(font.name, font)
  }

  addFonts(fonts: Font[]): void {
    if (!fonts || fonts.length == 0) {
      return
    }
    fonts.forEach((font) => {
      this.addFont(font)
    })
  }

  removeFont(font: Font | string): void {
    this.removeFonts([typeof font === 'string' ? this.fonts.get(font) ?? font : font])
  }

  removeFonts(fonts: Array<Font | string>, notify = true): void {
    if (!fonts || fonts.length == 0) {
      return
    }
    fonts.forEach((item) => {
      const name = typeof item === 'string' ? item : item.name
      this.fonts.delete(name)
    })
    if (notify) {
      this.notifyChange()
    }
  }

  async importFontFiles(files: File[]): Promise<{ imported: number; skipped: number }> {
    await this.initialize()
    const { fileVisitor, storage, locale, notifier } = this.dependencies
    if (!fileVisitor.supportFileSystem()) {
      return { imported: 0, skipped: files.length }
    }
    let imported = 0
    let skipped = 0
    for (const file of files) {
      const extension = (getExtension(file.name, true) ?? '').toLowerCase()
      if (!IMPORTED_EXTENSIONS.includes(extension)) {
        skipped += 1
        continue
      }
      const buffer = await file.arrayBuffer()
      const parsedFamily = parseFontFamilyName(buffer)
      const fallbackName = file.name.replace(/\.[^.]+$/, '')
      const family = parsedFamily || fallbackName
      if (!family) {
        skipped += 1
        continue
      }
      const leaf = `${sanitizeFileName(family)}-${getUuid(true)}${extension}`
      const opfsPath = `${IMPORTED_FONT_DIR}/${leaf}`
      const savedPath = await fileVisitor.saveFile(new Blob([buffer], { type: file.type }), opfsPath, {
        opfs: true,
      })
      if (!savedPath) {
        notifier.error(locale.getText('reader.importedFontsUnavailable', 'Saving imported fonts is not supported here'))
        skipped += 1
        continue
      }
      const font = new Font(`imported:${savedPath}`, this.formatFontFamily(family), family, ['*'])
      font.source = 'imported'
      font.opfsPath = savedPath
      font.language = '*'
      this.addFont(font)
      await saveImportedFontRecord(storage, font)
      imported += 1
    }
    if (skipped > 0 && imported === 0) {
      notifier.error(locale.getText('reader.importedFontsUnsupported', 'Only .ttf and .otf font files can be imported'))
    }
    if (imported > 0) {
      this.notifyChange()
    }
    return { imported, skipped }
  }

  async deleteImportedFont(name: string): Promise<void> {
    const font = this.fonts.get(name)
    if (!font || font.source !== 'imported') {
      return
    }
    const { fileVisitor, storage, fontActivator } = this.dependencies
    if (font.opfsPath) {
      await fileVisitor.deleteFile(font.opfsPath)
    }
    await deleteImportedFontRecord(storage, font.name)
    fontActivator.releaseImportedFont(font.name)
    this.removeFont(font)
  }

  clear(): void {
    this.fonts.clear()
    this.clearLocalFontBlobs()
    this.initFonts = false
    this.hasLoadedLocalFontsFlag = false
    this.notifyChange()
  }

  addChangeListener(listener: () => void): void {
    this.listeners.add(listener)
  }

  removeChangeListener(listener: () => void): void {
    this.listeners.delete(listener)
  }

  async dispose(): Promise<void> {
    this.listeners.clear()
    this.fonts.clear()
    this.clearLocalFontBlobs()
    this.initFonts = false
    this.hasLoadedLocalFontsFlag = false
  }

  private clearLocalFontBlobs() {
    this.localFontBlobs.clear()
  }

  protected formatFontFamily(fontFamily: string) {
    return formatFontFamily(fontFamily)
  }

  private getDefaultFont() {
    const title = this.dependencies.locale.getText('reader.resetToDefault', 'Default')
    const font = new Font('default', ContentCssVariables.FallbackFontFamily, title, ['*'])
    font.isDefault = true
    font.source = 'default'
    font.language = '*'
    return font
  }

  private matchesOs(font: Font, os: string) {
    const supportedOS = font.supportedOS
    if (supportedOS == undefined || supportedOS.length == 0) {
      return true
    }
    if (supportedOS == '*') {
      return true
    }
    return supportedOS.indexOf(os) >= 0 || supportedOS[0] == '*'
  }

  private matchesLanguage(font: Font, language: string) {
    const languages = Array.isArray(font.language) ? font.language : [font.language]
    return languages.some((item) => item == language || item == '*')
  }

  private async restoreImportedFonts() {
    const records = await loadImportedFontRecords(this.dependencies.storage)
    this.addFonts(records.map((record) => fontFromRecord(record)))
  }

  protected notifyChange() {
    for (const listener of [...this.listeners]) {
      listener()
    }
  }
}

const unwrapFamily = (family: string) => {
  let value = family
  if (value.startsWith("'") || value.startsWith('"')) {
    value = value.substring(1)
  }
  if (value.endsWith("'") || value.endsWith('"')) {
    value = value.substring(0, value.length - 1)
  }
  return value
}
