export type FormatCatalogEntry = {
  extension: string
  cover?: string
  tabIcon?: string
}

const FALLBACK_COVER = 'images/no-cover.jpg'

const extensions: string[] = []
const covers = new Map<string, string>()
const tabIcons = new Map<string, string>()

export const normalizeFormatExtension = (extension?: string | null) => {
  const value = extension?.trim().toLowerCase() ?? ''
  if (!value) {
    return ''
  }
  return value.startsWith('.') ? value : `.${value}`
}

export const registerFormatCatalogEntry = (entry: FormatCatalogEntry) => {
  const extension = normalizeFormatExtension(entry.extension)
  if (!extension || extensions.includes(extension)) {
    return
  }
  extensions.push(extension)
  if (entry.cover) {
    covers.set(extension, entry.cover)
  }
  if (entry.tabIcon) {
    tabIcons.set(extension, entry.tabIcon)
  }
}

export const formatCatalogExtensions = () => [...extensions]

export const formatCatalogAccept = () => extensions.join(',')

export const formatCatalogCover = (extension: string) =>
  covers.get(normalizeFormatExtension(extension)) ?? FALLBACK_COVER

export const formatCatalogTabIcon = (extension: string) =>
  tabIcons.get(normalizeFormatExtension(extension)) ?? ''
