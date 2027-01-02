import type { Resource } from '@/resource'
import { needsMetadataExtract } from '@/resource/bibliographicMetadata'
import { needsCoverExtract } from '@/resource/coverStatus'
import { asCoverPath, asFilePath } from '../syncPaths'

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export const cloneRecord = <T>(value: T): T => {
  if (!isPlainObject(value)) {
    return value
  }
  return { ...value } as T
}

export const toMap = <T>(items: T[], keyOf: (item: T) => string) => {
  const map = new Map<string, unknown>()
  for (const item of items) {
    const key = keyOf(item)
    if (key) {
      map.set(key, item)
    }
  }
  return map
}

export const stripLocalSyncFields = (value: unknown) => {
  if (!isPlainObject(value)) {
    return value
  }
  const next = { ...value }
  delete next.serverTime
  delete next.ownerId
  delete next.updatedAt
  delete next.syncedAtByChannel
  return next
}

export const asIssueDateText = (value: unknown) => {
  if (typeof value === 'string') {
    return value
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString()
  }
  return undefined
}

/** Resource JSON for remote storage. Device-local and legacy fields stay behind. */
export const toRemoteResource = (resource: Resource): Resource => {
  const remote = { ...resource }
  delete remote.id
  delete remote.sourceUrl
  delete remote.remoteCover
  delete remote.remoteResourceId
  delete remote.revokedRemoteResourceId
  delete remote.serverTime
  delete remote.fileSynced
  delete remote.opfs
  remote.handle = resource.customFileId && typeof resource.handle === 'string' ? resource.handle : null
  return remote
}

/** Merges a pulled resource with the device-local fields of the existing row. */
export const toLocalResource = (payload: Resource, existing?: Resource): Resource => {
  const resource = { ...payload }
  delete resource.id
  // Storage merges updates, so a missing cover path must be written to clear the old one.
  resource.coverPath = asCoverPath(resource.coverPath)
  delete resource.remoteCover
  delete resource.remoteResourceId
  delete resource.revokedRemoteResourceId
  delete resource.fileSynced
  const filePath = asFilePath(resource.filePath) ?? asFilePath(existing?.filePath)
  if (filePath) {
    resource.filePath = filePath
  } else {
    delete resource.filePath
  }
  const issueDate = asIssueDateText(resource.issueDate)
  if (issueDate) {
    resource.issueDate = issueDate
  }
  const aiIssueDate = asIssueDateText(resource.aiMetadata?.issueDate)
  if (resource.aiMetadata && aiIssueDate) {
    resource.aiMetadata = { ...resource.aiMetadata, issueDate: aiIssueDate }
  }
  if (existing) {
    resource.handle = existing.handle
    resource.simpleId = existing.simpleId
    resource.id = existing.id
    resource.opfs = existing.opfs
    if (existing.sourceUrl) {
      resource.sourceUrl = existing.sourceUrl
    } else {
      delete resource.sourceUrl
    }
  }
  return resource
}

/**
 * Keeps what this device already extracted when a pulled record predates extraction.
 * True when the merged record should be pushed back.
 */
export const keepLocalExtract = (resource: Resource, existing: Resource) => {
  let isKept = false
  if (existing.coverStatus === 'done' && needsCoverExtract(resource)) {
    resource.coverStatus = 'done'
    resource.coverErrorCount = existing.coverErrorCount ?? 0
    isKept = true
  }
  if (!needsMetadataExtract(existing) && needsMetadataExtract(resource)) {
    resource.author = existing.author
    const title = resource.title?.trim()
    if (existing.title && (!title || title === resource.fileName?.trim())) {
      resource.title = existing.title
    }
    if (existing.publisher && !resource.publisher) {
      resource.publisher = existing.publisher
    }
    if (existing.issueDate && !resource.issueDate) {
      resource.issueDate = existing.issueDate
    }
    isKept = true
  }
  return isKept
}
