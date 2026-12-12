import type { Resource } from './types'

export type DerivedReadStatus = 'unread' | 'reading' | 'read'

export const deriveReadStatus = (
  resource: Pick<Resource, 'manualReadStatus' | 'progress' | 'lastReadDate'>,
): DerivedReadStatus => {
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
