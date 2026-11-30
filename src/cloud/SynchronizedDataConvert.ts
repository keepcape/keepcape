import type { Resource } from '@/bookshelf/types'
import { TableNames } from '@/stores/TableNames'
import { needsOfficialFileUpload, type CloudAssistant } from './CloudAssistant'
import type { BookSyncResolver } from './BookSyncResolver'
import type { BookSyncScope } from './bookSyncScope'
import { resourceSyncKey } from './resourceSyncKey'

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const cloneRecord = <T>(value: T): T => {
  if (!isPlainObject(value)) {
    return value
  }
  return { ...value } as T
}

const asIssueDateText = (value: unknown) => {
  if (typeof value === 'string') {
    return value
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString()
  }
  return undefined
}

export type ISynchronizedDataConvert = {
  localToServerData: (tableName: string, key: string, value: unknown) => Promise<unknown>
  serverToLocalData: (
    tableName: string,
    key: string,
    value: unknown,
  ) => Promise<{ tableName: string; key: string; value: unknown } | undefined>
}

export type SynchronizedDataConvertDeps = {
  cloudAssistant: CloudAssistant
  bookResolver: BookSyncResolver
  getScope: () => BookSyncScope
}

/**
 * Converts local rows to the official sync payload. Resource files go through OSS first.
 */
export class SynchronizedDataConvert implements ISynchronizedDataConvert {
  constructor(private readonly deps: SynchronizedDataConvertDeps) {}

  localToServerData = async (tableName: string, key: string, value: unknown) => {
    if (tableName === TableNames.ResourceTableName) {
      return this.resourceLocalToServerData(value)
    }
    if (!this.allowRelatedRow(tableName, value, key)) {
      return null
    }
    return cloneRecord(value)
  }

  serverToLocalData = async (tableName: string, key: string, value: unknown) => {
    if (tableName === TableNames.ResourceTableName) {
      return this.resourceServerToLocalData(key, value)
    }
    if (!value) {
      return undefined
    }
    return { tableName, key, value }
  }

  private allowRelatedRow = (tableName: string, value: unknown, key: string) => {
    if (
      tableName === TableNames.FolderTableName ||
      tableName === TableNames.LlmChatsTableName ||
      tableName === TableNames.LlmMessagesTableName
    ) {
      if (tableName === TableNames.LlmChatsTableName && isPlainObject(value)) {
        const simpleIds = (value.scope as { simpleIds?: string[] } | undefined)?.simpleIds ?? []
        if (simpleIds.length === 0) {
          return true
        }
        return simpleIds.some((id) => this.deps.bookResolver.isIdIncluded(id, this.deps.getScope()))
      }
      if (tableName === TableNames.FolderTableName) {
        return true
      }
    }
    const simpleId = this.readSimpleId(value, key, tableName)
    if (!simpleId) {
      return tableName === TableNames.LlmMessagesTableName
    }
    return this.deps.bookResolver.isIdIncluded(simpleId, this.deps.getScope())
  }

  private readSimpleId = (value: unknown, key: string, tableName: string) => {
    if (tableName === TableNames.ReadingProgressTableName || tableName === TableNames.ReadingContextsTableName) {
      return key
    }
    if (tableName === TableNames.BookGlossaryTableName || tableName === TableNames.TranslateHintsTableName) {
      return key.split(':')[0]
    }
    if (tableName === TableNames.ResourceQuestionsTableName) {
      return key
    }
    if (tableName === TableNames.LlmLastChatsTableName) {
      return isPlainObject(value) ? String(value.simpleId ?? '') : ''
    }
    if (tableName === TableNames.FulltextTranslationsTableName) {
      return isPlainObject(value) ? String(value.simpleId ?? '') : ''
    }
    if (tableName === TableNames.ResourceSettingsTableName) {
      if (!isPlainObject(value)) {
        return ''
      }
      const simpleId = String(value.simpleId ?? '')
      return key === simpleId ? simpleId : ''
    }
    if (!isPlainObject(value)) {
      return ''
    }
    return String(value.simpleId ?? '')
  }

  private resourceLocalToServerData = async (value: unknown) => {
    if (!isPlainObject(value)) {
      return null
    }
    let resource = value as Resource
    const revokedId = resource.revokedRemoteResourceId?.trim()
    const included = this.deps.bookResolver.isIncluded(resource, this.deps.getScope())
    if (!included && !revokedId) {
      return null
    }
    if (included) {
      resource = await this.deps.cloudAssistant.synchronizeResource(resource)
      if (!resourceSyncKey(resource)) {
        return null
      }
      if (needsOfficialFileUpload(resource)) {
        resource = await this.deps.cloudAssistant.uploadOfficialFile(resource)
      }
      // A local file without a cloud id cannot be opened on another device.
      if (!resource.remoteResourceId?.trim() && !resource.customFileId?.trim()) {
        return null
      }
    } else if (!resourceSyncKey(resource)) {
      return null
    }
    const serverData = cloneRecord(resource) as Resource & { handle?: unknown; opfs?: boolean; sourceUrl?: string }
    delete serverData.id
    delete serverData.revokedRemoteResourceId
    delete serverData.sourceUrl
    if (!included) {
      delete serverData.remoteResourceId
      serverData.handle = null
      delete serverData.opfs
      return serverData
    }
    if (resource.customFileId && typeof resource.handle === 'string') {
      serverData.handle = resource.handle
    } else {
      serverData.handle = null
    }
    delete serverData.opfs
    return serverData
  }

  private resourceServerToLocalData = async (key: string, value: unknown) => {
    if (!isPlainObject(value)) {
      return undefined
    }
    const resource = { ...(value as Resource) }
    delete resource.id
    const issueDate = asIssueDateText(resource.issueDate)
    if (issueDate) {
      resource.issueDate = issueDate
    }
    const aiIssueDate = asIssueDateText(resource.aiMetadata?.issueDate)
    if (resource.aiMetadata && aiIssueDate) {
      resource.aiMetadata = { ...resource.aiMetadata, issueDate: aiIssueDate }
    }
    const simpleId = resource.simpleId?.trim() ?? ''
    if (!simpleId) {
      return undefined
    }
    const existing = this.deps.bookResolver.findSyncedResource(simpleId)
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
      if (!resource.remoteResourceId?.trim() && existing.remoteResourceId?.trim()) {
        resource.remoteResourceId = existing.remoteResourceId
      }
    }
    return {
      tableName: TableNames.ResourceTableName,
      key: existing?.simpleId?.trim() || simpleId,
      value: resource,
    }
  }
}
