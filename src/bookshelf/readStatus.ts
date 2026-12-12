import { deriveReadStatus } from '@/resource'
import type { DerivedReadStatus } from '@/resource'
import type { BookshelfItem, BookshelfReadStatus } from './types'

export { deriveReadStatus }
export type { DerivedReadStatus }

export const matchesReadStatus = (resource: BookshelfItem, status: BookshelfReadStatus) => {
  if (status === 'all') {
    return true
  }
  return deriveReadStatus(resource) === status
}
