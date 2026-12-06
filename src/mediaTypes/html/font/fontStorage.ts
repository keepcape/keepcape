import type { Font, FontSource } from '@foxycape/core/kernal'
import { Font as FontModel } from '@foxycape/core/kernal'
import type { IKVStorage } from '@/storage/IKVStorage'

export const IMPORTED_FONTS_TABLE = 'importedFonts'
export const FONTS_TABLE = 'fonts'
export const GOOGLE_FONTS_TABLE = 'googleFonts'
export const CURRENT_FONT_KEY = 'current'
export const FONT_PREVIEW_TEXT_KEY = 'previewText'
export const GOOGLE_FONT_SUBSETS_KEY = 'selectedSubsets'
export const GOOGLE_FONTS_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000

export type StoredFontRecord = {
  name: string
  family: string
  title: string
  source: FontSource
  cssApiUrl?: string
  opfsPath?: string
  supportedFontWeight?: string[]
}

export const toStoredFontRecord = (font: Font): StoredFontRecord => ({
  name: font.name,
  family: font.family,
  title: font.title,
  source: font.source ?? 'default',
  cssApiUrl: font.cssApiUrl,
  opfsPath: font.opfsPath,
  supportedFontWeight: font.supportedFontWeight,
})

export const fontFromRecord = (record: StoredFontRecord): Font => {
  const font = new FontModel(record.name, record.family, record.title, ['*'])
  font.source = record.source
  font.cssApiUrl = record.cssApiUrl
  font.opfsPath = record.opfsPath
  font.language = '*'
  if (record.source === 'system') {
    font.isSystemFont = true
  }
  if (record.source === 'default') {
    font.isDefault = true
  }
  if (record.supportedFontWeight) {
    font.supportedFontWeight = record.supportedFontWeight
  }
  return font
}

export const isStoredFontRecord = (value: unknown): value is StoredFontRecord => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const record = value as StoredFontRecord
  return typeof record.name === 'string' && typeof record.family === 'string' && typeof record.title === 'string'
}

export const loadImportedFontRecords = async (storage: IKVStorage) => {
  const all = await storage.getAll<StoredFontRecord>(IMPORTED_FONTS_TABLE)
  return [...all.values()].filter(isStoredFontRecord)
}

export const saveImportedFontRecord = async (storage: IKVStorage, font: Font) => {
  await storage.set(IMPORTED_FONTS_TABLE, font.name, toStoredFontRecord(font))
}

export const deleteImportedFontRecord = async (storage: IKVStorage, name: string) => {
  await storage.delete(IMPORTED_FONTS_TABLE, name)
}

export const loadCurrentFontRecord = async (storage: IKVStorage) => {
  const record = await storage.get<StoredFontRecord>(FONTS_TABLE, CURRENT_FONT_KEY)
  return isStoredFontRecord(record) ? record : undefined
}

export const saveCurrentFontRecord = async (storage: IKVStorage, font: Font) => {
  await storage.set(FONTS_TABLE, CURRENT_FONT_KEY, toStoredFontRecord(font))
}

export const loadFontPreviewText = async (storage: IKVStorage) => {
  const value = await storage.get<unknown>(FONTS_TABLE, FONT_PREVIEW_TEXT_KEY)
  return typeof value === 'string' ? value : ''
}

export const saveFontPreviewText = async (storage: IKVStorage, text: string) => {
  await storage.set(FONTS_TABLE, FONT_PREVIEW_TEXT_KEY, text)
}

export type GoogleFontListItem = {
  family: string
  variants?: string[]
}

export type GoogleFontsCacheRecord = {
  fetchedAt: number
  items: GoogleFontListItem[]
}

export const isGoogleFontsCacheRecord = (value: unknown): value is GoogleFontsCacheRecord => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const record = value as GoogleFontsCacheRecord
  return typeof record.fetchedAt === 'number' && Array.isArray(record.items)
}

export const isGoogleFontsCacheFresh = (
  record: GoogleFontsCacheRecord,
  now = Date.now(),
  ttlMs = GOOGLE_FONTS_CACHE_TTL_MS,
) => {
  return now - record.fetchedAt >= 0 && now - record.fetchedAt < ttlMs
}

export const loadGoogleFontsCache = async (storage: IKVStorage, subset: string) => {
  const record = await storage.get<GoogleFontsCacheRecord>(GOOGLE_FONTS_TABLE, subset)
  return isGoogleFontsCacheRecord(record) ? record : undefined
}

export const saveGoogleFontsCache = async (storage: IKVStorage, subset: string, items: GoogleFontListItem[]) => {
  const record: GoogleFontsCacheRecord = {
    fetchedAt: Date.now(),
    items,
  }
  await storage.set(GOOGLE_FONTS_TABLE, subset, record)
}

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

export const loadGoogleFontSubsetIds = async (storage: IKVStorage) => {
  const record = await storage.get<unknown>(GOOGLE_FONTS_TABLE, GOOGLE_FONT_SUBSETS_KEY)
  return isStringArray(record) ? record : []
}

export const saveGoogleFontSubsetIds = async (storage: IKVStorage, subsets: string[]) => {
  await storage.set(GOOGLE_FONTS_TABLE, GOOGLE_FONT_SUBSETS_KEY, subsets)
}

export const clearGoogleFontSubsetIds = async (storage: IKVStorage) => {
  await storage.delete(GOOGLE_FONTS_TABLE, GOOGLE_FONT_SUBSETS_KEY)
}
