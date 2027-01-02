import { hasSyncedFile } from '@/resource/types'
import { hasUsableRemoteCache } from './cover/coverOnlyCache'
import { resolveBookshelfSource } from './openBookshelfResource'
import type { Resource } from './types'

/** A synced book with neither a local file nor a complete cache. Reading it means downloading it. */
export const isRemoteOnlyBook = async (
  resource: Resource | null | undefined,
  visitor?: Parameters<typeof hasUsableRemoteCache>[1],
) => {
  if (!resource || !hasSyncedFile(resource)) {
    return false
  }
  try {
    if ((await resolveBookshelfSource(resource, visitor)) != null) {
      return false
    }
    return !(await hasUsableRemoteCache(resource, visitor))
  } catch {
    return true
  }
}
