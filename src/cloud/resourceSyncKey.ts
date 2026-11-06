type ResourceIdentity = {
  simpleId?: string
}

/**
 * Bookshelf sync key. Import stores this before any cloud file exists.
 */
export const resourceLocalKey = (resource?: Pick<ResourceIdentity, 'simpleId'> | null) => {
  const key = resource?.simpleId?.trim()
  return key || undefined
}

/** Official synchronizer key. Same identity as {@link resourceLocalKey}. */
export const resourceSyncKey = (resource?: Pick<ResourceIdentity, 'simpleId'> | null) =>
  resourceLocalKey(resource)
