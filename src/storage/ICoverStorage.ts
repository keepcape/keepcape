import type { ResourceCover } from '@/resource'

export type { ResourceCover }

export type ICoverStorage = {
  get: (ownerId: string, simpleId: string) => Promise<ResourceCover | undefined>
  /** SHA-1 of the displayed cover, `customCover` first. Undefined when there is no usable cover. */
  getHash: (ownerId: string, simpleId: string) => Promise<string | undefined>
  put: (ownerId: string, record: ResourceCover) => Promise<void>
  delete: (ownerId: string, simpleId: string) => Promise<void>
}
