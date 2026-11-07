import { isBookInSyncSet, type BookSyncScope } from '@/cloud/bookSyncScope'
import type { BookshelfItem } from './types'

const hasText = (value?: string) => Boolean(value?.trim())

export const hasOfficialCloudFile = (resource: Pick<BookshelfItem, 'remoteResourceId'>) =>
  hasText(resource.remoteResourceId)

export const officialCloudFileSize = (resource: Pick<BookshelfItem, 'remoteResourceId' | 'size'>) => {
  if (!hasOfficialCloudFile(resource)) {
    return 0
  }
  return typeof resource.size === 'number' && Number.isFinite(resource.size) ? resource.size : 0
}

export const isUnsyncedResource = (
  resource: Pick<BookshelfItem, 'from' | 'customFileId' | 'remoteResourceId' | 'allowSync'>,
  scope: BookSyncScope = 'all',
) => {
  if (!isBookInSyncSet(resource.allowSync, scope)) {
    return true
  }
  if (hasText(resource.remoteResourceId) || hasText(resource.customFileId)) {
    return false
  }
  return resource.from == null || resource.from === 'local'
}

export const collectOfficialCloudTargets = async (
  resources: readonly BookshelfItem[],
  loadFull: (
    resource: BookshelfItem,
  ) => Promise<Pick<BookshelfItem, 'remoteResourceId' | 'size'> | undefined>,
) => {
  const targets: BookshelfItem[] = []
  for (const resource of resources) {
    const full = (await loadFull(resource)) ?? resource
    if (!hasOfficialCloudFile(full)) {
      continue
    }
    targets.push({
      ...resource,
      remoteResourceId: full.remoteResourceId,
      size: typeof full.size === 'number' ? full.size : resource.size,
    })
  }
  return targets
}
