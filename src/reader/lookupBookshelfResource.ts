import type { IOwner } from '@/identity/IOwner'
import type { Resource } from '@/resource'
import type { IStorage } from '@/storage/IStorage'

export type BookshelfResourceIds = {
  simpleId?: string
}

export type BookshelfResourceLookup = {
  storage: Pick<IStorage, 'resource'>
  owner: IOwner
}

export const lookupBookshelfResource = async (
  ids?: BookshelfResourceIds,
  lookup?: BookshelfResourceLookup,
): Promise<Resource | undefined> => {
  if (!lookup) {
    return undefined
  }
  const simpleId = ids?.simpleId?.trim()
  if (!simpleId) {
    return undefined
  }
  const ownerId = await lookup.owner.getOwnerId()
  return lookup.storage.resource.getBySimpleId(ownerId, simpleId)
}
