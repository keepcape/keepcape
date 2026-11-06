import type { ResourceCover } from '@/bookshelf/types'

export type { ResourceCover }

export type ICoverStorage = {
  get: (ownerId: string, simpleId: string) => Promise<ResourceCover | undefined>
  put: (ownerId: string, record: ResourceCover) => Promise<void>
  delete: (ownerId: string, simpleId: string) => Promise<void>
}
