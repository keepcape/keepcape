import type { ResourceMetadataOverlay } from '@/resource/metadataOverlay'

/** Fields stored on an open resource tab. Book identity is only `simpleId`. */
export type ResourceTabPayload = {
  simpleId?: string
  /** Bookshelf row id. Not the book identity. */
  bookshelfId?: number
  remoteResourceId?: string
  fileName?: string
  extension?: string
  fileSize?: number
  metadata?: ResourceMetadataOverlay
}
