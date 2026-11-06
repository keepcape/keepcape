import type { Resource } from '@/bookshelf/types'
import type { StorageOrigin } from './IStorage'

export type { Resource }

export interface IResourceStorage {
  add: (ownerId: string, resource: Resource, from?: StorageOrigin) => Promise<Resource>
  get: (ownerId: string, id: number) => Promise<Resource | undefined>
  getBySimpleId: (ownerId: string, simpleId: string) => Promise<Resource | undefined>
  getByResourceId: (ownerId: string, resourceId: string) => Promise<Resource | undefined>
  list: (ownerId: string) => Promise<Resource[]>
  update: (ownerId: string, resource: Resource, from?: StorageOrigin) => Promise<void>
  delete: (ownerId: string, id: number, from?: StorageOrigin) => Promise<void>
}
