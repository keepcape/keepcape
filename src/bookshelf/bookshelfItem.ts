import type { BookshelfItem, Resource } from './types'
import { omitEmpty } from '@/lib/stringFormatter'

export const BOOKSHELF_ABSTRACT_MAX_CHARS = 280

const flattenText = (
  resource: Resource,
  field: 'title' | 'author' | 'publisher' | 'issueDate' | 'abstract',
) => omitEmpty(resource[field]) ?? omitEmpty(resource.aiMetadata?.[field])

const truncateAbstract = (value?: string) => {
  if (!value) {
    return undefined
  }
  if (value.length <= BOOKSHELF_ABSTRACT_MAX_CHARS) {
    return value
  }
  return value.slice(0, BOOKSHELF_ABSTRACT_MAX_CHARS)
}

export const toBookshelfItem = (resource: Resource): BookshelfItem => {
  const item: BookshelfItem = {}
  if (resource.id != null) {
    item.id = resource.id
  }
  const simpleId = omitEmpty(resource.simpleId)
  if (simpleId) {
    item.simpleId = simpleId
  }
  const resourceId = omitEmpty(resource.resourceId)
  if (resourceId) {
    item.resourceId = resourceId
  }
  const customFileId = omitEmpty(resource.customFileId)
  if (customFileId) {
    item.customFileId = customFileId
  }
  const remoteResourceId = omitEmpty(resource.remoteResourceId)
  if (remoteResourceId) {
    item.remoteResourceId = remoteResourceId
  }
  const metadataSynced = resource.serverTime != null && resource.serverTime !== ''
  if (resource.fileSynced === true || (resource.fileSynced == null && metadataSynced)) {
    item.fileSynced = true
  } else if (resource.fileSynced === false) {
    item.fileSynced = false
  }
  const remoteCover = omitEmpty(resource.remoteCover)
  if (remoteCover) {
    item.remoteCover = remoteCover
  }
  const fileName = omitEmpty(resource.fileName)
  if (fileName) {
    item.fileName = fileName
  }
  const title = flattenText(resource, 'title')
  if (title) {
    item.title = title
  }
  const author = flattenText(resource, 'author')
  if (author) {
    item.author = author
  } else if (resource.author !== undefined || resource.aiMetadata?.author !== undefined) {
    item.author = ''
  }
  const publisher = flattenText(resource, 'publisher')
  if (publisher) {
    item.publisher = publisher
  }
  const issueDate = flattenText(resource, 'issueDate')
  if (issueDate) {
    item.issueDate = issueDate
  }
  const abstract = truncateAbstract(flattenText(resource, 'abstract'))
  if (abstract) {
    item.abstract = abstract
  }
  if (resource.folderId) {
    item.folderId = resource.folderId
  }
  if (resource.from) {
    item.from = resource.from
  }
  if (typeof resource.progress === 'number' && Number.isFinite(resource.progress)) {
    item.progress = resource.progress
  }
  if (resource.lastReadDate != null) {
    item.lastReadDate = resource.lastReadDate
  }
  if (resource.importDate != null) {
    item.importDate = resource.importDate
  }
  if (resource.updateDate != null) {
    item.updateDate = resource.updateDate
  }
  if (resource.manualReadStatus) {
    item.manualReadStatus = resource.manualReadStatus
  }
  if (typeof resource.duration === 'number' && Number.isFinite(resource.duration)) {
    item.duration = resource.duration
  }
  const extension = omitEmpty(resource.extension)
  if (extension) {
    item.extension = extension
  }
  if (typeof resource.size === 'number' && Number.isFinite(resource.size)) {
    item.size = resource.size
  }
  if (resource.coverStatus) {
    item.coverStatus = resource.coverStatus
  }
  if (resource.coverErrorCount != null) {
    item.coverErrorCount = resource.coverErrorCount
  }
  return item
}
