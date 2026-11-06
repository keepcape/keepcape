export const ANONYMOUS_OWNER_ID = ''

export const formatOwnerId = (ownerId: string | undefined): string => {
  if (ownerId == null || ownerId === 'undefined') {
    return ANONYMOUS_OWNER_ID
  }
  return String(ownerId)
}

/**
 * Logged-in queries also include pre-login rows stored under empty ownerId.
 * Guest queries only read the empty owner.
 */
export const ownerIdsForQuery = (ownerId: string | undefined): string[] => {
  const owner = formatOwnerId(ownerId)
  if (!owner) {
    return [ANONYMOUS_OWNER_ID]
  }
  return [owner, ANONYMOUS_OWNER_ID]
}

export const mergeById = <T>(groups: readonly T[][], getId: (item: T) => string): T[] => {
  const seen = new Set<string>()
  const result: T[] = []
  for (const group of groups) {
    for (const item of group) {
      const id = getId(item)
      if (seen.has(id)) {
        continue
      }
      seen.add(id)
      result.push(item)
    }
  }
  return result
}
