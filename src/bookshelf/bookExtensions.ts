import { registerFormatCatalog } from '@/mediaTypes/registerAll'
import {
  formatCatalogAccept,
  formatCatalogCover,
  formatCatalogExtensions,
  formatCatalogTabIcon,
} from '@/mediaTypes/formatCatalog'

const ensureFormatCatalog = () => {
  registerFormatCatalog()
}

export const resourceExtensions = () => {
  ensureFormatCatalog()
  return formatCatalogExtensions()
}

export const resourceAccept = () => {
  ensureFormatCatalog()
  return formatCatalogAccept()
}

export const resourceCoverPath = (extension: string) => {
  ensureFormatCatalog()
  return formatCatalogCover(extension)
}

export const resourceTabIconPath = (extension: string) => {
  ensureFormatCatalog()
  return formatCatalogTabIcon(extension)
}
