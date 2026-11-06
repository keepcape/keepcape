import type { Table } from 'dexie'
import type { ImageSizeDescriptor } from '@foxycape/core/mediaTypes/html/renderer/image/IHtmlImageLoader'
import type { IImageSizeStorage, StoredImageSizes } from '../IImageSizeStorage'
import { formatOwnerId, mergeById, ownerIdsForQuery } from '../ownerQuery'

type ImageSizeRow = StoredImageSizes
type ImageSizesTableSource = () => Table<ImageSizeRow, [string, string, string]> | undefined

/**
 * IndexedDB {@link IImageSizeStorage} on the shared Dexie `imageSizes` object store.
 * `ownerId` and `url` are stored as `''` when omitted so compound indexes include every row.
 * IndexedDB skips index entries when a key path is `undefined`.
 */
export class DexieImageSizeStorage implements IImageSizeStorage {
  constructor(private readonly getTable: ImageSizesTableSource) {}

  get = async (ownerId: string, simpleId: string, url: string): Promise<StoredImageSizes | undefined> => {
    const table = this.getTable()
    const id = this.formatSimpleId(simpleId)
    if (!table || !id) {
      return undefined
    }
    const formattedUrl = this.formatUrl(url)
    for (const owner of ownerIdsForQuery(ownerId)) {
      const row = await table.get([owner, id, formattedUrl])
      if (row) {
        return row
      }
    }
    return undefined
  }

  put = async (ownerId: string, record: StoredImageSizes): Promise<void> => {
    const table = this.getTable()
    const id = this.formatSimpleId(record?.simpleId)
    if (!table || !id) {
      return
    }
    await table.put({
      ownerId: formatOwnerId(ownerId),
      simpleId: id,
      url: this.formatUrl(record.url),
      sizes: this.formatSizes(record.sizes),
    })
  }

  delete = async (ownerId: string, simpleId: string, url: string): Promise<void> => {
    const table = this.getTable()
    const id = this.formatSimpleId(simpleId)
    if (!table || !id) {
      return
    }
    await table.delete([formatOwnerId(ownerId), id, this.formatUrl(url)])
  }

  listBySimpleId = async (ownerId: string, simpleId: string): Promise<StoredImageSizes[]> => {
    const table = this.getTable()
    const id = this.formatSimpleId(simpleId)
    if (!table || !id) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table.where('[ownerId+simpleId]').equals([owner, id]).toArray(),
      ),
    )
    return mergeById(groups, (item) => item.url)
  }

  deleteBySimpleId = async (ownerId: string, simpleId: string): Promise<void> => {
    const table = this.getTable()
    const id = this.formatSimpleId(simpleId)
    if (!table || !id) {
      return
    }
    await table.where('[ownerId+simpleId]').equals([formatOwnerId(ownerId), id]).delete()
  }

  private formatSimpleId = (simpleId: string | undefined): string | undefined => {
    if (simpleId == null || simpleId === '' || simpleId === 'undefined') {
      return undefined
    }
    return simpleId
  }

  private formatUrl = (url: string | undefined): string => url ?? ''

  private formatSizes = (sizes: ImageSizeDescriptor[] | undefined): ImageSizeDescriptor[] =>
    Array.isArray(sizes) ? sizes : []
}
