import { getExtension } from '@foxycape/core/kernal/common/path'
import { EPUB_CATALOG_ENTRIES } from './epub/catalog'
import { FB2_CATALOG_ENTRIES } from './fb2/catalog'
import { HTML_CATALOG_ENTRIES } from './html/catalog'
import { MOBI_CATALOG_ENTRIES } from './mobi/catalog'
import { PDF_CATALOG_ENTRIES } from './pdf/catalog'
import { TEXT_CATALOG_ENTRIES } from './txt/catalog'

export type FormatId = 'html' | 'epub' | 'fb2' | 'mobi' | 'txt' | 'pdf'

export type FormatCatalogEntry = {
  extension: string
  formatId: FormatId
  cover?: string
  tabIcon?: string
  fileIcon?: string
}

const FALLBACK_COVER = 'images/no-cover.jpg'

const FORMAT_CATALOG_ENTRIES: readonly FormatCatalogEntry[] = [
  ...HTML_CATALOG_ENTRIES,
  ...EPUB_CATALOG_ENTRIES,
  ...FB2_CATALOG_ENTRIES,
  ...MOBI_CATALOG_ENTRIES,
  ...TEXT_CATALOG_ENTRIES,
  ...PDF_CATALOG_ENTRIES,
]

const extensions: string[] = []
const formatIds: FormatId[] = []
const formatIdByExtension = new Map<string, FormatId>()
const covers = new Map<string, string>()
const tabIcons = new Map<string, string>()
const fileIcons = new Map<string, string>()

export const normalizeFormatExtension = (extension?: string | null) => {
  const value = extension?.trim().toLowerCase() ?? ''
  if (!value) {
    return ''
  }
  return value.startsWith('.') ? value : `.${value}`
}

for (const entry of FORMAT_CATALOG_ENTRIES) {
  const extension = normalizeFormatExtension(entry.extension)
  if (!extension || extensions.includes(extension)) {
    continue
  }
  extensions.push(extension)
  formatIdByExtension.set(extension, entry.formatId)
  if (!formatIds.includes(entry.formatId)) {
    formatIds.push(entry.formatId)
  }
  if (entry.cover) {
    covers.set(extension, entry.cover)
  }
  if (entry.tabIcon) {
    tabIcons.set(extension, entry.tabIcon)
  }
  if (entry.fileIcon) {
    fileIcons.set(extension, entry.fileIcon)
  }
}

export const formatCatalogExtensions = () => [...extensions]

export const formatCatalogIds = () => [...formatIds]

export const formatIdForExtension = (extension?: string | null) =>
  formatIdByExtension.get(normalizeFormatExtension(extension))

export const formatCatalogAccept = () => extensions.join(',')

export const formatCatalogCover = (extension: string) =>
  covers.get(normalizeFormatExtension(extension)) ?? FALLBACK_COVER

export const formatCatalogTabIcon = (extension: string) =>
  tabIcons.get(normalizeFormatExtension(extension)) ?? ''

export const formatFileIconPath = (fileName: string) =>
  fileIcons.get(normalizeFormatExtension(getExtension(fileName, true))) ?? ''
