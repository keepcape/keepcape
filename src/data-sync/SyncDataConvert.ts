import type { IAccount } from '@/account'
import type { IFileVisitor } from '@/fileVisitor'
import type { Resource } from '@/resource'
import type { IStorage } from '@/storage/IStorage'
import { TableNames } from '@/storage/TableNames'
import type { BookSyncResolver } from '@/cloud/BookSyncResolver'
import type { BookSyncScope } from '@/cloud/bookSyncScope'
import { resourceSyncKey } from '@/cloud/resourceSyncKey'
import type { ISynchronizedDataConvert } from '@/cloud/SynchronizedDataConvert'
import { coverPath, filePath, sha1Hex } from './syncPaths'
import { readStorageBlob, writeStorageBlob } from './fileStorageBytes'
import type { IFileStorage } from './sync-source'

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

export type SyncDataConvertDeps = {
  files: IFileStorage
  fileVisitor: IFileVisitor
  storage: IStorage
  account: IAccount
  bookResolver: BookSyncResolver
  getScope: () => BookSyncScope
}

const dataUrlToBlob = async (dataUrl: string) => {
  if (!dataUrl.startsWith('data:')) {
    return undefined
  }
  const response = await fetch(dataUrl)
  return response.blob()
}

const blobToDataUrl = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return `data:${blob.type || 'image/jpeg'};base64,${btoa(binary)}`
}

/**
 * Converts local rows for metadata sync. Book bytes go through {@link IFileStorage}.
 */
export class SyncDataConvert implements ISynchronizedDataConvert {
  constructor(private readonly deps: SyncDataConvertDeps) {}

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
    const syncKey = resourceSyncKey(resource)
    if (!syncKey) {
      return null
    }
    let storedFilePath: string | undefined
    let storedCoverPath: string | undefined
    if (included) {
      const uploadedFile = await this.uploadBookFile(resource)
      resource = uploadedFile.resource
      storedFilePath = uploadedFile.path
      const uploadedCover = await this.uploadCover(resource, syncKey)
      resource = uploadedCover.resource
      storedCoverPath = uploadedCover.path
    }
    const serverData = cloneRecord(resource) as Resource & {
      handle?: unknown
      opfs?: boolean
      sourceUrl?: string
      filePath?: string
      coverPath?: string
    }
    delete serverData.id
    delete serverData.revokedRemoteResourceId
    delete serverData.sourceUrl
    delete serverData.remoteCover
    if (storedFilePath) {
      serverData.filePath = storedFilePath
    }
    if (storedCoverPath) {
      serverData.coverPath = storedCoverPath
    }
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

  private uploadBookFile = async (resource: Resource) => {
    if (resource.customFileId?.trim() || !resource.handle) {
      return { resource, path: undefined as string | undefined }
    }
    const blob = await this.deps.fileVisitor.readFile(resource.handle)
    if (!blob || blob.size === 0) {
      throw new Error('File is empty')
    }
    const path = filePath(await sha1Hex(blob))
    if (!(await this.deps.files.hasFile(path))) {
      await writeStorageBlob(this.deps.files, path, blob)
    }
    return { resource: { ...resource, fileSynced: true }, path }
  }

  private uploadCover = async (resource: Resource, syncKey: string) => {
    const ownerId = (await this.deps.account.getOwnerId()) || resource.ownerId || ''
    const cover = await this.deps.storage.cover.get(ownerId, syncKey)
    const dataUrl = cover?.customCover || cover?.cover
    if (!dataUrl) {
      return { resource, path: undefined as string | undefined }
    }
    const blob = await dataUrlToBlob(dataUrl)
    if (!blob || blob.size === 0) {
      return { resource, path: undefined as string | undefined }
    }
    const path = coverPath(await sha1Hex(blob))
    if (!(await this.deps.files.hasFile(path))) {
      await writeStorageBlob(this.deps.files, path, blob)
    }
    return { resource, path }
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
    if (!resource.handle) {
      const path = typeof value.filePath === 'string' ? value.filePath.trim() : ''
      if (path) {
        const blob = await readStorageBlob(this.deps.files, path)
        if (blob && blob.size > 0) {
          const fileName = resource.fileName || `${simpleId}${resource.extension ?? ''}`
          resource.handle = await this.deps.fileVisitor.saveFile(blob, fileName, { opfs: true, root: 'library' })
          resource.opfs = true
          resource.fileSynced = true
        }
      }
    }
    const storedCoverPath = typeof value.coverPath === 'string' ? value.coverPath.trim() : ''
    await this.downloadCover(simpleId, storedCoverPath)
    const local = resource as Resource & { filePath?: string; coverPath?: string }
    delete local.filePath
    delete local.coverPath
    return {
      tableName: TableNames.ResourceTableName,
      key: existing?.simpleId?.trim() || simpleId || key,
      value: local,
    }
  }

  private downloadCover = async (simpleId: string, path: string) => {
    if (!path) {
      return
    }
    const ownerId = await this.deps.account.getOwnerId()
    const existing = await this.deps.storage.cover.get(ownerId, simpleId)
    if (existing?.customCover || existing?.cover) {
      return
    }
    const blob = await readStorageBlob(this.deps.files, path)
    if (!blob || blob.size === 0) {
      return
    }
    await this.deps.storage.cover.put(ownerId, {
      simpleId,
      cover: await blobToDataUrl(blob),
    })
  }
}
