import type { ContentRange } from '@foxycape/core/kernal/ContentRange'
import type { IFileVisitor } from '@/fileVisitor'
import type { IImage } from './IImage'
import type { IMarker } from '@/services/mark/IMarker'
import type { Mark } from '@/services/mark/Mark'

export type CollectedImageDeps = {
  fileVisitor: IFileVisitor
  resizeImage: IImage['resizeImage']
}

export interface ICollectedImage {
  buildThumbnail: (blob: Blob) => Promise<string | undefined>
  save: (blob: Blob, simpleId: string, markId: string, nameHint?: string) => Promise<string | undefined>
  delete: (filePath?: string) => Promise<void>
  isCollected: (marker: IMarker | null | undefined, imageUrl: string, docUrl?: string) => Promise<boolean>
  toggle: (
    marker: IMarker,
    input: {
      imageUrl: string
      docUrl?: string
      blob: Blob
      target: Range
      contentRange?: ContentRange
      text?: string
      nameHint?: string
    },
  ) => Promise<{ collected: boolean; mark: Mark | null }>
  findMark: (marker: IMarker, imageUrl: string, docUrl?: string) => Promise<Mark | undefined>
}
