import type { Table } from 'dexie'
import type { Resource } from '@/bookshelf/types'
import type { IResourceStorage } from '../IResourceStorage'
import { formatOwnerId, mergeById, ownerIdsForQuery } from '../ownerQuery'
import { omitEmpty } from '@/lib/stringFormatter'
type ResourceRow = Resource & { ownerId: string; id: number }
type ResourcesTableSource = () => Table<ResourceRow, number> | undefined

const toRow = (ownerId: string, resource: Resource): Omit<ResourceRow, 'id'> & { id?: number } => {
  const owner = formatOwnerId(ownerId)
  const { id, customFileId, resourceId, simpleId, folderId, ...rest } = resource
  const row: Omit<ResourceRow, 'id'> & { id?: number } = {
    ...rest,
    ownerId: owner,
    resourceId: omitEmpty(resourceId),
    simpleId: omitEmpty(simpleId),
    customFileId: omitEmpty(customFileId),
  }
  const nextFolderId = omitEmpty(folderId)
  if (nextFolderId) {
    row.folderId = nextFolderId
  }
  if (id != null) {
    row.id = id
  }
  return row
}

/**
 * IndexedDB {@link IResourceStorage} on the shared Dexie `resources` object store.
 * Empty `customFileId` / `simpleId` are omitted so compound indexes stay sparse.
 * Rows without `simpleId` are not inserted.
 */
export class DexieResourceStorage implements IResourceStorage {
  constructor(private readonly getTable: ResourcesTableSource) {}

  add = async (ownerId: string, resource: Resource): Promise<Resource> => {
    const table = this.getTable()
    if (!table || !omitEmpty(resource.simpleId)) {
      return resource
    }
    const row = toRow(ownerId, resource)
    const id = await table.add(row as ResourceRow)
    return { ...row, id }
  }

  get = async (ownerId: string, id: number): Promise<Resource | undefined> => {
    const table = this.getTable()
    if (!table || !Number.isFinite(id)) {
      return undefined
    }
    const row = await table.get(id)
    if (!row) {
      return undefined
    }
    const owners = new Set(ownerIdsForQuery(ownerId))
    if (!owners.has(formatOwnerId(row.ownerId))) {
      return undefined
    }
    return row
  }

  getBySimpleId = async (ownerId: string, simpleId: string): Promise<Resource | undefined> => {
    const table = this.getTable()
    const id = omitEmpty(simpleId)
    if (!table || !id) {
      return undefined
    }
    for (const owner of ownerIdsForQuery(ownerId)) {
      const row = await table.where('[ownerId+simpleId]').equals([owner, id]).first()
      if (row) {
        return row
      }
    }
    return undefined
  }

  getByResourceId = async (ownerId: string, resourceId: string): Promise<Resource | undefined> => {
    const table = this.getTable()
    const id = omitEmpty(resourceId)
    if (!table || !id) {
      return undefined
    }
    for (const owner of ownerIdsForQuery(ownerId)) {
      const row = await table.where('[ownerId+resourceId]').equals([owner, id]).first()
      if (row) {
        return row
      }
    }
    return undefined
  }

  list = async (ownerId: string): Promise<Resource[]> => {
    const table = this.getTable()
    if (!table) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) => table.where('ownerId').equals(owner).toArray()),
    )
    return mergeById(groups, (item) => item.simpleId || String(item.id)).sort(
      (a, b) => (b.importDate ?? 0) - (a.importDate ?? 0),
    )
  }

  update = async (ownerId: string, resource: Resource): Promise<void> => {
    const table = this.getTable()
    const id = resource.id
    if (!table || id == null) {
      return
    }
    const existing = await this.get(ownerId, id)
    if (!existing) {
      return
    }
    await table.put(toRow(existing.ownerId ?? ownerId, { ...existing, ...resource, id }) as ResourceRow)
  }

  delete = async (ownerId: string, id: number): Promise<void> => {
    const table = this.getTable()
    if (!table || !Number.isFinite(id)) {
      return
    }
    const existing = await this.get(ownerId, id)
    if (!existing) {
      return
    }
    await table.delete(id)
  }
}
