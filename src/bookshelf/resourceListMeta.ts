import { formatFileSize } from '@foxycape/core/kernal/common/data'
import { getExtension } from '@foxycape/core/kernal/common/path'
import type { BookshelfItem, Resource, ResourceSource } from './types'

type ResourceTextField = 'title' | 'author' | 'publisher' | 'issueDate' | 'abstract'

export type ResourceMetadataOverlay = {
  title?: string
  author?: string
  publisher?: string
  issueDate?: string
  fileName?: string
  extension?: string
  size?: number
}

const SOURCE_LABELS: Record<ResourceSource, { key: string; fallback: string }> = {
  local: { key: 'bookshelf.sourceLocal', fallback: 'Local' },
  googledrive: { key: 'bookshelf.sourceGoogleDrive', fallback: 'Google Drive' },
  onedrive: { key: 'bookshelf.sourceOneDrive', fallback: 'OneDrive' },
  dropbox: { key: 'bookshelf.sourceDropbox', fallback: 'Dropbox' },
  baidu: { key: 'bookshelf.sourceBaidu', fallback: 'Baidu Netdisk' },
  opds: { key: 'bookshelf.sourceOpds', fallback: 'OPDS' },
}

const asResourceText = (value: unknown) => {
  if (typeof value === 'string') {
    return value.trim()
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString()
  }
  return ''
}

export const pickResourceText = (
  resource: BookshelfItem | Resource,
  field: ResourceTextField,
) =>
  asResourceText(resource[field]) ||
  ('aiMetadata' in resource ? asResourceText(resource.aiMetadata?.[field]) : '') ||
  ''

/** Bookshelf fields that should overlay file metadata. Manual values win over AI. */
export const metadataFromResource = (
  resource: BookshelfItem | Resource,
): ResourceMetadataOverlay | undefined => {
  const overlay: ResourceMetadataOverlay = {}
  const title = pickResourceText(resource, 'title')
  if (title) {
    overlay.title = title
  }
  const author = pickResourceText(resource, 'author')
  if (author) {
    overlay.author = author
  }
  const publisher = pickResourceText(resource, 'publisher')
  if (publisher) {
    overlay.publisher = publisher
  }
  const issueDate = pickResourceText(resource, 'issueDate')
  if (issueDate) {
    overlay.issueDate = issueDate
  }
  const fileName = resource.fileName?.trim()
  if (fileName) {
    overlay.fileName = fileName
  }
  const extension = resource.extension?.trim()
  if (extension) {
    overlay.extension = extension
  }
  if (typeof resource.size === 'number' && Number.isFinite(resource.size) && resource.size >= 0) {
    overlay.size = resource.size
  }
  return Object.keys(overlay).length ? overlay : undefined
}

export const formatResourceExtension = (resource: BookshelfItem | Resource) => {
  const name = resource.fileName || resource.title || ''
  const raw = (resource.extension || getExtension(name, true) || '').trim()
  if (!raw) {
    return ''
  }
  return raw.replace(/^\./, '').toUpperCase()
}

export const formatResourceSize = (size?: number) => {
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) {
    return ''
  }
  return formatFileSize(size, '')
}

export const resourceSourceLabel = (
  from: ResourceSource | undefined,
  t: (key: string, fallback: string) => string,
) => {
  if (!from) {
    return ''
  }
  const item = SOURCE_LABELS[from]
  return item ? t(item.key, item.fallback) : from
}

export const joinMetaParts = (parts: Array<string | undefined>) =>
  parts.map((part) => part?.trim()).filter(Boolean).join(' · ')
