import type { ImageSizeDescriptor } from '@foxycape/core/mediaTypes/html/renderer/image/IHtmlImageLoader'

export type StoredImageSizes = {
  ownerId: string
  simpleId: string
  url: string
  sizes: ImageSizeDescriptor[]
}

/**
 * Persist per-document image sizes keyed by owner, book identity, and document url.
 */
export type IImageSizeStorage = {
  get: (ownerId: string, simpleId: string, url: string) => Promise<StoredImageSizes | undefined>
  put: (ownerId: string, record: StoredImageSizes) => Promise<void>
  delete: (ownerId: string, simpleId: string, url: string) => Promise<void>
  listBySimpleId: (ownerId: string, simpleId: string) => Promise<StoredImageSizes[]>
  deleteBySimpleId: (ownerId: string, simpleId: string) => Promise<void>
}
