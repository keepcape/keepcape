import type { SimpleMatrix } from '@foxycape/core/kernal'
import type { IClipboard, IFileVisitor } from '@/fileVisitor'
import type { FileSaveNoticePorts } from '@/fileVisitor/fileSaveNotice'

export type SaveImageDeps = {
  clipboard: IClipboard
  fileVisitor: IFileVisitor
  notice?: FileSaveNoticePorts
}

export interface ISaveImage {
  saveExportedImage: (fileName: string, blob: Blob) => Promise<boolean>
  copyExportedImage: (
    image: ImageBitmapSource | string,
    matrix?: SimpleMatrix,
    maxSize?: number,
  ) => Promise<void>
  copyImageBlob: (data: Blob) => Promise<void>
}
