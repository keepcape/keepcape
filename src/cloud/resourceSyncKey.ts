import { isProvisionalSimpleId } from '@/bookshelf/provisionalSimpleId'

type ResourceIdentity = {
  simpleId?: string
}

/**
 * Bookshelf sync key. Import stores this before any cloud file exists.
 * A provisional `source:remoteId` is not a sync key until the content id is known.
 */
export const resourceLocalKey = (resource?: Pick<ResourceIdentity, 'simpleId'> | null) => {
  const key = resource?.simpleId?.trim()
  if (!key || isProvisionalSimpleId(key)) {
    return undefined
  }
  return key
}

/** Official synchronizer key. Same identity as {@link resourceLocalKey}. */
export const resourceSyncKey = (resource?: Pick<ResourceIdentity, 'simpleId'> | null) =>
  resourceLocalKey(resource)
