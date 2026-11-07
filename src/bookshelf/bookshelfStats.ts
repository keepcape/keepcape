import type { BookSyncScope } from '@/cloud/bookSyncScope'
import { deriveReadStatus } from './readStatus'
import { isUnsyncedResource } from './syncStatus'
import type { BookshelfItem } from './types'

export type BookshelfStats = {
  total: number
  read: number
  reading: number
  unread: number
  synced: number
  unsynced: number
  duration: number
}

export const computeBookshelfStats = (
  resources: readonly BookshelfItem[],
  scope: BookSyncScope = 'all',
): BookshelfStats => {
  let read = 0
  let reading = 0
  let unread = 0
  let synced = 0
  let unsynced = 0
  let duration = 0
  for (const resource of resources) {
    const status = deriveReadStatus(resource)
    if (status === 'read') {
      read += 1
    } else if (status === 'reading') {
      reading += 1
    } else {
      unread += 1
    }
    if (isUnsyncedResource(resource, scope)) {
      unsynced += 1
    } else {
      synced += 1
    }
    if (typeof resource.duration === 'number' && Number.isFinite(resource.duration)) {
      duration += Math.max(0, resource.duration)
    }
  }
  return {
    total: resources.length,
    read,
    reading,
    unread,
    synced,
    unsynced,
    duration,
  }
}

export const splitReadingDuration = (seconds: number) => {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  return {
    hours: Math.floor(total / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  }
}
