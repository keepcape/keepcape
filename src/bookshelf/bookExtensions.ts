import { getExtension } from '@foxycape/core/kernal/common/path'
import { registerFormatCatalog } from '@/mediaTypes/registerAll'
import {
  formatCatalogAccept,
  formatCatalogCover,
  formatCatalogExtensions,
  formatCatalogTabIcon,
} from '@/mediaTypes/formatCatalog'

const formatFileIcons: Record<string, string> = {
  '.pdf': 'images/pdf.png',
  '.epub': 'images/epub.png',
  '.azw3': 'images/azw3.svg',
  '.mobi': 'images/mobi.svg',
  '.fb2': 'images/fb2.svg',
  '.txt': 'images/txt.svg',
}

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

export const formatFileIconPath = (fileName: string) =>
  formatFileIcons[getExtension(fileName, true) ?? ''] ?? ''
