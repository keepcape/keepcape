import type { IAccount } from '@/account'
import { digestStream } from '@/crypto/hash'
import { ensureFilePermission, isFileSystemFileHandle } from '@/fileVisitor/fileHandle'
import type { IFileVisitor } from '@/fileVisitor/IFileVisitor'
import type { Resource } from '@/resource'
import { bytesToCoverDataUrl, coverDataUrlToBytes, isCoverDataUrl } from '@/storage/coverFiles'
import type { IStorage } from '@/storage/IStorage'
import { TableNames } from '@/storage/TableNames'
import type { BookSyncResolver } from '@/cloud/BookSyncResolver'
import type { BookSyncScope } from '@/cloud/bookSyncScope'
import { resourceSyncKey } from '@/cloud/resourceSyncKey'
import type { ISynchronizedDataConvert } from '@/cloud/SynchronizedDataConvert'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import { asCoverPath, asFilePath, coverPath, filePath, sha1Hex } from './syncPaths'
import { readStorageBytes, writeStorageBlob, writeStorageBytes } from './fileStorageBytes'
import type { IFileStorage } from './sync-source'
import { cloneRecord, isPlainObject, toLocalResource, toRemoteResource } from './tables/syncTableHelpers'

export type SyncDataConvertDeps = {
  files: IFileStorage
  fileVisitor: IFileVisitor
  globalWorker?: Pick<IGlobalWorker, 'computeFileHash'>
  storage: IStorage
  account: IAccount
  bookResolver: BookSyncResolver
  getScope: () => BookSyncScope
}

const readCoverBytes = (value: string | undefined) => {
  if (!isCoverDataUrl(value)) {
    return undefined
  }
  try {
    const bytes = coverDataUrlToBytes(value)
    return bytes.byteLength > 0 ? bytes : undefined
  } catch {
    return undefined
  }
}

/**
 * Converts local rows for metadata sync. Book bytes go through {@link IFileStorage} on push.
 * Pull keeps `filePath`; the book itself downloads when it is opened.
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

  private resourceLocalToServerData = async (value: unknown): Promise<Resource | null> => {
    if (!isPlainObject(value)) {
      return null
    }
    const resource = value as Resource
    const syncKey = resourceSyncKey(resource)
    if (!syncKey) {
      return null
    }
    const knownPath = asFilePath(resource.filePath)
    if (!this.deps.bookResolver.isIncluded(resource, this.deps.getScope())) {
      // The processor removes this file and the record, then reports the opt-out.
      return knownPath ? { ...toRemoteResource(resource), filePath: knownPath, handle: null } : null
    }
    const storedFilePath = await this.ensureBookFile(resource, knownPath)
    if (!storedFilePath && !resource.customFileId?.trim()) {
      return null
    }
    // Cover extraction and edits may land while the book uploads.
    const ownerId = (await this.deps.account.getOwnerId()) || resource.ownerId || ''
    const remote = toRemoteResource((await this.deps.storage.resource.getBySimpleId(ownerId, syncKey)) ?? resource)
    if (storedFilePath) {
      remote.filePath = storedFilePath
    } else {
      delete remote.filePath
    }
    const storedCoverPath = await this.ensureCover(ownerId, syncKey, asCoverPath(resource.coverPath))
    if (storedCoverPath) {
      remote.coverPath = storedCoverPath
    } else {
      delete remote.coverPath
    }
    return remote
  }

  /** A recorded path was uploaded by an earlier push, so it is reused as is. */
  private ensureBookFile = async (resource: Resource, knownPath: string | undefined) => {
    const handle = resource.handle
    if (knownPath || resource.customFileId?.trim() || !handle) {
      return knownPath
    }
    if (isFileSystemFileHandle(handle) && !(await ensureFilePermission(handle))) {
      throw new Error('No permission to read file')
    }
    const blob = await this.deps.fileVisitor.readFile(handle)
    if (!blob || blob.size === 0) {
      throw new Error('File is empty')
    }
    const worker = this.deps.globalWorker
    const path = filePath(worker ? await worker.computeFileHash(blob, 'SHA-1') : await sha1Hex(blob))
    if (!(await this.deps.files.hasFile(path))) {
      await writeStorageBlob(this.deps.files, path, blob)
    }
    return path
  }

  /** Reads the cover bytes only when the local cover differs from the recorded one. */
  private ensureCover = async (ownerId: string, syncKey: string, knownPath: string | undefined) => {
    const hash = await this.deps.storage.cover.getHash(ownerId, syncKey)
    if (!hash || coverPath(hash) === knownPath) {
      return knownPath
    }
    const cover = await this.deps.storage.cover.get(ownerId, syncKey)
    const bytes = readCoverBytes(cover?.customCover) ?? readCoverBytes(cover?.cover)
    if (!bytes) {
      return knownPath
    }
    const path = coverPath(await digestStream(bytes, 'SHA-1'))
    if (!(await this.deps.files.hasFile(path))) {
      await writeStorageBytes(this.deps.files, path, bytes)
    }
    return path
  }

  private resourceServerToLocalData = async (key: string, value: unknown) => {
    if (!isPlainObject(value)) {
      return undefined
    }
    const simpleId = (value as Resource).simpleId?.trim() ?? ''
    if (!simpleId) {
      return undefined
    }
    const existing = this.deps.bookResolver.findSyncedResource(simpleId)
    const local = toLocalResource(value as Resource, existing)
    if (local.coverPath) {
      // A cover that is gone remotely is extracted again when the book is opened.
      const hasCover = await this.downloadCover(simpleId, local.coverPath)
      local.coverStatus = hasCover ? 'done' : 'pending'
      local.coverErrorCount = 0
      if (!hasCover) {
        local.coverPath = undefined
      }
    }
    return {
      tableName: TableNames.ResourceTableName,
      key: existing?.simpleId?.trim() || simpleId || key,
      value: local,
    }
  }

  /** False when neither side has a usable cover. */
  private downloadCover = async (simpleId: string, path: string) => {
    const ownerId = await this.deps.account.getOwnerId()
    if (await this.deps.storage.cover.getHash(ownerId, simpleId)) {
      return true
    }
    const bytes = await readStorageBytes(this.deps.files, path)
    const cover = bytes ? bytesToCoverDataUrl(bytes) : undefined
    if (!cover) {
      return false
    }
    try {
      await this.deps.storage.cover.put(ownerId, { simpleId, cover })
    } catch {
      return false
    }
    return true
  }
}
