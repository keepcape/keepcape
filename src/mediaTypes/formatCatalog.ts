import { getExtension } from '@foxycape/core/kernal/common/path'
import type { FormatCatalogEntry, FormatFamily, FormatId } from './formatModule'
import { FORMAT_MODULES } from './formatModules'

export type { FormatCatalogEntry, FormatFamily, FormatId } from './formatModule'

const FALLBACK_COVER = 'images/no-cover.jpg'

const FORMAT_CATALOG_ENTRIES: readonly FormatCatalogEntry[] = FORMAT_MODULES.flatMap(
  (module) => module.catalog,
)

const extensions: string[] = []
const formatIds: FormatId[] = []
const formatIdByExtension = new Map<string, FormatId>()
const familyByFormatId = new Map<FormatId, FormatFamily>()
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

for (const module of FORMAT_MODULES) {
  familyByFormatId.set(module.id, module.family)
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

export const formatFamilyForId = (formatId?: string | null) =>
  formatId ? familyByFormatId.get(formatId) : undefined

export const formatFamilyForExtension = (extension?: string | null) =>
  formatFamilyForId(formatIdForExtension(extension))

export const formatCatalogExtensionsByFamily = (family: FormatFamily) =>
  extensions.filter((extension) => formatFamilyForExtension(extension) === family)

export const formatCatalogAccept = () => extensions.join(',')

export const formatCatalogCover = (extension: string) =>
  covers.get(normalizeFormatExtension(extension)) ?? FALLBACK_COVER

export const formatCatalogTabIcon = (extension: string) =>
  tabIcons.get(normalizeFormatExtension(extension)) ?? ''

export const formatFileIconPath = (fileName: string) =>
  fileIcons.get(normalizeFormatExtension(getExtension(fileName, true))) ?? ''
