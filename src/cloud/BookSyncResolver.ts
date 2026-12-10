import type { IOwner } from '@/identity/IOwner'
import type { Resource } from '@/bookshelf/types'
import type { IStorage } from '@/storage/IStorage'
import { indexAllowSync, lookupAllowSync } from '@/storage/resourceSettings'
import { isBookInSyncSet, type BookSyncScope } from './bookSyncScope'

export class BookSyncResolver {
  private resources: Resource[] = []
  private allowSync = new Map<string, boolean>()

  constructor(
    private readonly storage: IStorage,
    private readonly owner: IOwner,
  ) {}

  refresh = async () => {
    const ownerId = await this.owner.getOwnerId()
    this.resources = await this.storage.resource.list(ownerId)
    this.allowSync = await indexAllowSync(this.storage.kv)
  }

  findByAnyId = (id?: string | number) => {
    if (id == null || id === '') {
      return undefined
    }
    const resourceId = String(id)
    return this.resources.find(
      (item) => item.resourceId === resourceId || item.simpleId === resourceId,
    )
  }

  /** Shelf row for a pulled resource. Identity is simpleId. */
  findSyncedResource = (simpleId?: string) => {
    const localId = simpleId?.trim()
    if (!localId) {
      return undefined
    }
    return this.resources.find((item) => item.simpleId === localId)
  }

  isIncluded = (resource: Resource | undefined, scope: BookSyncScope) => {
    if (!resource) {
      return false
    }
    return isBookInSyncSet(
      lookupAllowSync(this.allowSync, resource.simpleId),
      scope,
    )
  }

  isIdIncluded = (id: string | number | undefined, scope: BookSyncScope) =>
    this.isIncluded(this.findByAnyId(id), scope)

  hasBookMissingCloudFile = (scope: BookSyncScope) =>
    this.resources.some(
      (resource) =>
        this.isIncluded(resource, scope) &&
        !resource.remoteResourceId?.trim() &&
        !resource.customFileId?.trim(),
    )

  /** An included row still needs a push. Local file upload clears `serverTime` after the id is saved. */
  hasUnpushedResource = (scope: BookSyncScope) =>
    this.resources.some((resource) => this.isIncluded(resource, scope) && !resource.serverTime)
}
