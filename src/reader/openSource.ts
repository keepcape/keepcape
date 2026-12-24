import { OpenOptions } from '@foxycape/core/kernal'
import { getExtension, getFileName } from '@foxycape/core/kernal/common/path'
import sampleEpubUrl from '@/assets/sample.epub?url'
import { formatCatalogExtensions, normalizeFormatExtension } from '@/mediaTypes/formatCatalog'
import type { ResourceTabPayload } from '@/reader-api/resourceTabPayload'

export const SAMPLE_EPUB_FILE_NAME = 'sample.epub'

const resolveSampleEpubUrl = () => {
  const href = globalThis.location?.href
  if (!href) {
    return sampleEpubUrl
  }
  return new URL(sampleEpubUrl, href).href
}

/** Fetch the bundled sample as a File so desktop hosts never treat its URL as a disk path. */
export const loadSampleEpubFile = async () => {
  const response = await fetch(resolveSampleEpubUrl())
  if (!response.ok) {
    throw new Error('Unable to open the sample')
  }
  const blob = await response.blob()
  return new File([blob], SAMPLE_EPUB_FILE_NAME, {
    type: blob.type || 'application/epub+zip',
  })
}

const catalogTitleExtensions = new Set(formatCatalogExtensions())

export const isLikelyFileNameTitle = (title: string, fileName?: string) => {
  const value = title.trim()
  if (!value) {
    return true
  }
  if (fileName && value === fileName.trim()) {
    return true
  }
  return catalogTitleExtensions.has(normalizeFormatExtension(getExtension(value, true)))
}

export const resolveOpenedTabTitle = (input: {
  metadataTitle?: string
  tabTitle?: string
  fileName?: string
}) => {
  const fileName = input.fileName?.trim() || SAMPLE_EPUB_FILE_NAME
  const metadataTitle = input.metadataTitle?.trim() || ''
  const tabTitle = input.tabTitle?.trim() || ''
  if (metadataTitle && !isLikelyFileNameTitle(metadataTitle, fileName)) {
    return metadataTitle
  }
  if (tabTitle && !isLikelyFileNameTitle(tabTitle, fileName)) {
    return tabTitle
  }
  return tabTitle || metadataTitle || fileName
}

const nonEmpty = (value?: string) => {
  const trimmed = value?.trim()
  return trimmed || undefined
}

/** Copy the official OSS id onto a tab payload. Not part of core OpenOptions. */
export const openRemoteFrom = (
  source?: ResourceTabPayload | null,
): Pick<ResourceTabPayload, 'remoteResourceId'> => {
  const remoteResourceId = nonEmpty(source?.remoteResourceId)
  return remoteResourceId ? { remoteResourceId } : {}
}

export const hasRemoteOpenIdentity = (source?: ResourceTabPayload | null) =>
  Boolean(nonEmpty(source?.remoteResourceId))

/** Copy bookshelf metadata overlay onto OpenOptions for FileLoadPipeline merge. */
export const openMetadataFrom = (
  source?: ResourceTabPayload | null,
): Pick<OpenOptions, 'metadata'> => {
  if (!source?.metadata) {
    return {}
  }
  return { metadata: source.metadata as unknown as OpenOptions['metadata'] }
}

/** Copy stored file name / extension / size onto OpenOptions for native URI opens. */
export const openFileMetaFrom = (
  source?: ResourceTabPayload | null,
): Pick<OpenOptions, 'fileName' | 'extension' | 'fileSize'> => {
  const fileName = nonEmpty(source?.fileName)
  const extension = nonEmpty(source?.extension)
  const fileSize = source?.fileSize
  const size = typeof fileSize === 'number' && Number.isFinite(fileSize) && fileSize > 0 ? fileSize : undefined
  return {
    ...(fileName ? { fileName } : {}),
    ...(extension ? { extension } : {}),
    ...(size ? { fileSize: size } : {}),
  }
}

export const createOpenOptions = (source: unknown, extra?: Partial<OpenOptions>): OpenOptions => {
  const openOptions = Object.assign(new OpenOptions(), extra)
  if (source instanceof File) {
    openOptions.extension = extra?.extension || getExtension(source.name) || ''
    openOptions.fileName = extra?.fileName || source.name
    openOptions.fileSize = extra?.fileSize ?? source.size
    return openOptions
  }
  if (typeof FileSystemFileHandle !== 'undefined' && source instanceof FileSystemFileHandle) {
    openOptions.extension = extra?.extension || getExtension(source.name) || ''
    openOptions.fileName = extra?.fileName || source.name
    return openOptions
  }
  if (typeof source === 'string') {
    openOptions.extension = extra?.extension || getExtension(source) || ''
    openOptions.fileName = extra?.fileName || getFileName(source)
  }
  return openOptions
}
