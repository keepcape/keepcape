import type { BookshelfItem, BookshelfReadStatus } from './types'

export type DerivedReadStatus = Exclude<BookshelfReadStatus, 'all'>

export const deriveReadStatus = (resource: BookshelfItem): DerivedReadStatus => {
  if (resource.manualReadStatus === 'read' || resource.manualReadStatus === 'unread') {
    return resource.manualReadStatus
  }
  const progress = resource.progress
  const hasProgress = typeof progress === 'number' && Number.isFinite(progress)
  if (hasProgress && progress >= 1) {
    return 'read'
  }
  if (hasProgress && progress > 0) {
    return 'reading'
  }
  if (resource.lastReadDate) {
    return 'reading'
  }
  return 'unread'
}

export const matchesReadStatus = (resource: BookshelfItem, status: BookshelfReadStatus) => {
  if (status === 'all') {
    return true
  }
  return deriveReadStatus(resource) === status
}
