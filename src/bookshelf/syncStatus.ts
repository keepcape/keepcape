import { isBookInSyncSet, type BookSyncScope } from '@/cloud/bookSyncScope'
import { hasSyncedFile } from '@/resource/types'
import type { BookshelfItem } from './types'

export { hasSyncedFile }

export const syncedFileSize = (resource: Pick<BookshelfItem, 'filePath' | 'size'>) => {
  if (!hasSyncedFile(resource)) {
    return 0
  }
  return typeof resource.size === 'number' && Number.isFinite(resource.size) ? resource.size : 0
}

/** Synced only after the sync task sets `fileSynced`. Import source and stored path do not count. */
export const isUnsyncedResource = (
  resource: Pick<BookshelfItem, 'fileSynced' | 'allowSync'>,
  scope: BookSyncScope = 'all',
) => {
  if (!isBookInSyncSet(resource.allowSync, scope)) {
    return true
  }
  return resource.fileSynced !== true
}

export const collectSyncedFileTargets = async (
  resources: readonly BookshelfItem[],
  loadFull: (
    resource: BookshelfItem,
  ) => Promise<Pick<BookshelfItem, 'filePath' | 'size'> | undefined>,
) => {
  const targets: BookshelfItem[] = []
  for (const resource of resources) {
    const full = (await loadFull(resource)) ?? resource
    if (!hasSyncedFile(full)) {
      continue
    }
    targets.push({
      ...resource,
      filePath: full.filePath,
      size: typeof full.size === 'number' ? full.size : resource.size,
    })
  }
  return targets
}
