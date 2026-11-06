import { formatFileSize } from '@foxycape/core/kernal/common/data'
import { getMimetype } from '@foxycape/core/kernal/common/mimetypes'
import { getFileNameWithoutExtension } from '@foxycape/core/kernal/common/path'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { IAccount } from '@/account'
import type { Resource } from '@/bookshelf/types'
import type { IFileVisitor } from '@/fileVisitor'
import type { IObjectBackend } from '@/object-store'
import type { IGlobalWorker } from '@/workers'
import { OSS_STORAGE_FULL_CODE } from '@/oss'
import type { IStorage } from '@/storage/IStorage'
import { requestStorageFullNotice } from '@/user/UserEventNames'
import type { StorageOrigin } from '@/storage/IStorage'
import { isOfficialStorageFull } from '@/user-center/plans/planTypes'

export type CloudAssistantDeps = {
  objectBackend: IObjectBackend
  storage: IStorage
  account: IAccount
  fileVisitor: IFileVisitor
  globalWorker?: IGlobalWorker
}

const revokeContentBatchSize = 1000

/** A local file still needs its own copy in official storage. Drive links and existing copies do not. */
export const needsOfficialFileUpload = (resource: Pick<Resource, 'customFileId' | 'remoteResourceId' | 'handle'>) => {
  if (resource.customFileId?.trim() || resource.remoteResourceId?.trim()) {
    return false
  }
  return Boolean(resource.handle)
}

const dataUrlToBlob = async (dataUrl: string) => {
  if (!dataUrl.startsWith('data:')) {
    return undefined
  }
  const response = await fetch(dataUrl)
  return response.blob()
}

type PermissionedFileHandle = FileSystemFileHandle & {
  queryPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState>
  requestPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState>
}

const ensureReadableHandle = async (handle: Resource['handle']) => {
  if (
    typeof FileSystemFileHandle !== 'undefined' &&
    handle instanceof FileSystemFileHandle
  ) {
    const fileHandle = handle as PermissionedFileHandle
    const current = await fileHandle.queryPermission?.({ mode: 'read' })
    if (current === 'granted') {
      return
    }
    const next = await fileHandle.requestPermission?.({ mode: 'read' })
    if (next !== 'granted') {
      throw new Error('No permission to read file')
    }
  }
}

/**
 * Shelf metadata and official file upload.
 * Metadata sync uploads the cover. {@link CloudAssistant.uploadOfficialFile} uploads the book.
 */
export class CloudAssistant {
  constructor(private readonly deps: CloudAssistantDeps) {}

  /** Cover travels with shelf metadata. The book file is uploaded separately. */
  synchronizeResource = async (resource: Resource): Promise<Resource> => {
    if (!resource) {
      return resource
    }
    if (await this.isOfficialStorageFull()) {
      return resource
    }
    if (!resource.remoteCover) {
      return this.uploadCover(resource)
    }
    return resource
  }

  /** Upload the book file when shelf metadata says an official copy is required. */
  uploadOfficialFile = async (resource: Resource): Promise<Resource> => {
    if (!resource || !needsOfficialFileUpload(resource)) {
      return resource
    }
    if (await this.isOfficialStorageFull()) {
      return resource
    }
    return this.uploadResourceFile(resource)
  }

  revokeOfficialFile = async (resource: Resource) => {
    await this.revokeOfficialFiles([resource])
  }

  revokeOfficialFiles = async (resources: readonly Resource[]) => {
    const remoteResourceIds = [
      ...new Set(resources.map((item) => item.remoteResourceId?.trim()).filter(Boolean)),
    ]
    if (remoteResourceIds.length === 0 || this.deps.objectBackend.kind !== 'official') {
      return
    }
    if (!this.deps.objectBackend.revokeContent) {
      throw new Error('Failed to remove the cloud file')
    }
    let currentFileLength: number | undefined
    for (let offset = 0; offset < remoteResourceIds.length; offset += revokeContentBatchSize) {
      const batch = remoteResourceIds.slice(offset, offset + revokeContentBatchSize)
      const result = await this.deps.objectBackend.revokeContent(batch.join(','))
      if (!result.success) {
        throw new Error(result.description || 'Failed to remove the cloud file')
      }
      if (result.data?.currentFileLength != null) {
        currentFileLength = Number(result.data.currentFileLength)
      }
    }
    const user = await this.deps.account.getUser()
    if (user && currentFileLength != null) {
      user.currentFileLength = currentFileLength
      await this.deps.account.saveUser(user, false)
      return
    }
    await this.deps.account.refreshUser(true)
  }

  private isOfficialStorageFull = async () => {
    if (this.deps.objectBackend.kind !== 'official') {
      return false
    }
    const user = await this.deps.account.getUser()
    if (!isOfficialStorageFull(user)) {
      return false
    }
    requestStorageFullNotice()
    return true
  }

  private uploadCover = async (resource: Resource): Promise<Resource> => {
    const ownerId = (await this.deps.account.getOwnerId()) || resource.ownerId || ''
    const cover = resource.simpleId
      ? await this.deps.storage.cover.get(ownerId, resource.simpleId)
      : undefined
    const dataUrl = cover?.customCover || cover?.cover
    if (!dataUrl) {
      return resource
    }
    const blob = await dataUrlToBlob(dataUrl)
    if (!blob || blob.size === 0) {
      return resource
    }
    const fileName = `${resource.title ?? getFileNameWithoutExtension(resource.fileName ?? '')}.jpg`
    const uploadResult = await this.deps.objectBackend.uploadFile(fileName, blob, 'cover', {
      timeout: 600 * 1000,
    })
    if (uploadResult.code === OSS_STORAGE_FULL_CODE) {
      requestStorageFullNotice()
      throw new Error(
        `Your storage space has been used up,Used:${formatFileSize(userLength(await this.deps.account.getUser()))}`,
      )
    }
    const remoteCover = uploadResult.data?.fileCdnUrl || uploadResult.data?.fileUrl
    if (!uploadResult.success || !remoteCover) {
      throw new Error('Failed upload cover')
    }
    const next = { ...resource, remoteCover }
    await this.writeResource(next)
    return next
  }

  private uploadResourceFile = async (resource: Resource): Promise<Resource> => {
    if (!resource.handle) {
      return resource
    }
    await ensureReadableHandle(resource.handle)
    const file = await this.deps.fileVisitor.readFile(resource.handle)
    if (!file || file.size === 0) {
      throw new Error('File is empty')
    }
    const fileName = resource.fileName || `${getRandomId()}${resource.extension ?? ''}`
    const data = new Blob([await file.arrayBuffer()], {
      type: getMimetype(resource.extension ?? ''),
    })
    const uploadResult = await this.deps.objectBackend.uploadFile(
      fileName,
      data,
      'content',
      { timeout: 600 * 1000 },
      resource.simpleId?.trim() || undefined,
    )
    if (uploadResult.code === OSS_STORAGE_FULL_CODE) {
      requestStorageFullNotice()
      const user = await this.deps.account.getUser()
      throw new Error(
        `Your storage space has been used up,Used:${formatFileSize(userLength(user))}`,
      )
    }
    if (!uploadResult.success || !uploadResult.data) {
      throw new Error(`Failed to upload resource file, ${uploadResult.description ?? ''}`)
    }
    if (uploadResult.data.currentFileLength != null) {
      const user = await this.deps.account.getUser()
      if (user) {
        user.currentFileLength = Number(uploadResult.data.currentFileLength)
        await this.deps.account.saveUser(user, false)
      }
    } else {
      await this.deps.account.refreshUser(true)
    }
    const next = {
      ...resource,
      remoteResourceId:
        uploadResult.data.resourceId != null ? String(uploadResult.data.resourceId) : resource.remoteResourceId,
    }
    await this.writeResource(next, 'local')
    return next
  }

  private writeResource = async (resource: Resource, from: StorageOrigin = 'server') => {
    const ownerId = (await this.deps.account.getOwnerId()) || resource.ownerId || ''
    if (resource.id != null) {
      await this.deps.storage.resource.update(ownerId, resource, from)
    }
  }
}

const userLength = (user?: { currentFileLength?: number } | undefined) => user?.currentFileLength ?? 0
