import type { PdfScrollMode, PdfSpreadMode } from '@foxycape/core/mediaTypes/pdf/renderer/layout/IPdfRendererLayout'
import { CustomPdfOptions } from '@/mediaTypes/pdf/CustomPdfOptions'
import { FORMAT_SETTINGS_TABLE } from '@/storage/formatSettingsTable'
import type { IKVStorage } from '@/storage/IKVStorage'
import { pickContentTextColorAlpha } from '@/theme/content-text-color'
import { DEFAULT_THEME_NAME, pickFormatThemeName } from '@/theme/theme-catalog'

export const PDF_FORMAT_KEY = 'pdf'

export type PdfFormatRecord = {
  enableViewPdfImages?: boolean
  enableViewWholePagePdfImages?: boolean
  enablePdfThemeColorRemap?: boolean
  removeHorizonalMargin?: boolean
  scrollMode?: PdfScrollMode
  spreadMode?: PdfSpreadMode
  themeName?: string
  contentTextColorAlpha?: number
}

export const DEFAULT_PDF_FORMAT: Required<Omit<PdfFormatRecord, 'contentTextColorAlpha'>> = {
  enableViewPdfImages: true,
  enableViewWholePagePdfImages: false,
  enablePdfThemeColorRemap: true,
  removeHorizonalMargin: false,
  scrollMode: 'vertical',
  spreadMode: 'single',
  themeName: DEFAULT_THEME_NAME,
}

export const pickPdfFormatOptions = (value?: PdfFormatRecord | null): PdfFormatRecord => {
  if (!value) {
    return {}
  }
  const patch: PdfFormatRecord = {}
  if (typeof value.enableViewPdfImages === 'boolean') {
    patch.enableViewPdfImages = value.enableViewPdfImages
  }
  if (typeof value.enableViewWholePagePdfImages === 'boolean') {
    patch.enableViewWholePagePdfImages = value.enableViewWholePagePdfImages
  }
  if (typeof value.enablePdfThemeColorRemap === 'boolean') {
    patch.enablePdfThemeColorRemap = value.enablePdfThemeColorRemap
  }
  if (typeof value.removeHorizonalMargin === 'boolean') {
    patch.removeHorizonalMargin = value.removeHorizonalMargin
  }
  if (value.scrollMode === 'horizontal' || value.scrollMode === 'vertical') {
    patch.scrollMode = value.scrollMode
  }
  if (value.spreadMode === 'single' || value.spreadMode === 'double' || value.spreadMode === 'doubleBook') {
    patch.spreadMode = value.spreadMode
  }
  const themeName = pickFormatThemeName(value.themeName)
  if (themeName) {
    patch.themeName = themeName
  }
  const contentTextColorAlpha = pickContentTextColorAlpha(value.contentTextColorAlpha)
  if (contentTextColorAlpha !== undefined) {
    patch.contentTextColorAlpha = contentTextColorAlpha
  }
  return patch
}

export const isEmptyPdfFormat = (record?: PdfFormatRecord | null) =>
  Object.keys(pickPdfFormatOptions(record)).length === 0

export const isPdfFormatRecord = (value: unknown): value is PdfFormatRecord => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  return true
}

export const diffPdfFormat = (current: PdfFormatRecord): PdfFormatRecord => {
  const record: PdfFormatRecord = {}
  if (
    typeof current.enableViewPdfImages === 'boolean' &&
    current.enableViewPdfImages !== DEFAULT_PDF_FORMAT.enableViewPdfImages
  ) {
    record.enableViewPdfImages = current.enableViewPdfImages
  }
  if (
    typeof current.enableViewWholePagePdfImages === 'boolean' &&
    current.enableViewWholePagePdfImages !== DEFAULT_PDF_FORMAT.enableViewWholePagePdfImages
  ) {
    record.enableViewWholePagePdfImages = current.enableViewWholePagePdfImages
  }
  if (
    typeof current.enablePdfThemeColorRemap === 'boolean' &&
    current.enablePdfThemeColorRemap !== DEFAULT_PDF_FORMAT.enablePdfThemeColorRemap
  ) {
    record.enablePdfThemeColorRemap = current.enablePdfThemeColorRemap
  }
  if (
    typeof current.removeHorizonalMargin === 'boolean' &&
    current.removeHorizonalMargin !== DEFAULT_PDF_FORMAT.removeHorizonalMargin
  ) {
    record.removeHorizonalMargin = current.removeHorizonalMargin
  }
  if (current.scrollMode && current.scrollMode !== DEFAULT_PDF_FORMAT.scrollMode) {
    record.scrollMode = current.scrollMode
  }
  if (current.spreadMode && current.spreadMode !== DEFAULT_PDF_FORMAT.spreadMode) {
    record.spreadMode = current.spreadMode
  }
  const themeName = pickFormatThemeName(current.themeName)
  if (themeName) {
    record.themeName = themeName
  }
  const contentTextColorAlpha = pickContentTextColorAlpha(current.contentTextColorAlpha)
  if (contentTextColorAlpha !== undefined) {
    record.contentTextColorAlpha = contentTextColorAlpha
  }
  return record
}

export const applyPdfFormat = (stored?: PdfFormatRecord | null) => {
  const { themeName: _themeName, ...options } = pickPdfFormatOptions(stored)
  return Object.assign(new CustomPdfOptions(), options)
}

export class PdfFormatStore {
  constructor(private readonly storage: IKVStorage) {}

  async getPdf(): Promise<PdfFormatRecord | undefined> {
    const stored = await this.storage.get<unknown>(FORMAT_SETTINGS_TABLE, PDF_FORMAT_KEY)
    if (!isPdfFormatRecord(stored)) {
      return undefined
    }
    const record = pickPdfFormatOptions(stored)
    return isEmptyPdfFormat(record) ? undefined : record
  }

  async savePdf(record: PdfFormatRecord): Promise<void> {
    const next = diffPdfFormat(record)
    if (isEmptyPdfFormat(next)) {
      await this.storage.delete(FORMAT_SETTINGS_TABLE, PDF_FORMAT_KEY)
      return
    }
    await this.storage.set(FORMAT_SETTINGS_TABLE, PDF_FORMAT_KEY, next)
  }
}
