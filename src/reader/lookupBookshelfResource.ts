import type { Resource } from '@/bookshelf/types'
import { getHostContext, hasHostContext } from '@/hostContext'

export type BookshelfResourceIds = {
  simpleId?: string
}

export const lookupBookshelfResource = async (
  ids?: BookshelfResourceIds,
): Promise<Resource | undefined> => {
  if (!hasHostContext()) {
    return undefined
  }
  const simpleId = ids?.simpleId?.trim()
  if (!simpleId) {
    return undefined
  }
  const { storage, owner } = getHostContext()
  const ownerId = await owner.getOwnerId()
  return storage.resource.getBySimpleId(ownerId, simpleId)
}
