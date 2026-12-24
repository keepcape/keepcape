import type { SimpleMatrix } from '@foxycape/core/kernal'
import { getBlob } from '@foxycape/core/kernal/html/image'
import { notifyImageSaved } from '@/notifier/fileSaveNotice'
import { downloadBlob } from './dom'
import { transcodeImageToPng } from './exportImageBlob'
import type { ISaveImage, SaveImageDeps } from './ISaveImage'

export type { ISaveImage, SaveImageDeps } from './ISaveImage'

export const createSaveImage = (deps: SaveImageDeps): ISaveImage => {
  const copyImageBlob = async (data: Blob) => {
    const clipboard = deps.clipboard
    const mimeType = data.type || 'image/png'
    const blob = clipboard.supportsImageType(mimeType) ? data : await transcodeImageToPng(data)
    await clipboard.writeImage(blob)
  }

  return {
    saveExportedImage: async (fileName: string, blob: Blob) => {
      try {
        if (!deps.fileVisitor.supportFileSystem()) {
          await downloadBlob(fileName, blob)
          notifyImageSaved(true, deps.notice)
          return true
        }
        const url = await deps.fileVisitor.saveFile(blob, fileName)
        if (!url) {
          return false
        }
        notifyImageSaved(true, deps.notice)
        return true
      } catch {
        notifyImageSaved(false, deps.notice)
        return false
      }
    },
    copyExportedImage: async (
      image: ImageBitmapSource | string,
      matrix?: SimpleMatrix,
      maxSize?: number,
    ) => {
      const blobObject = await getBlob(image, matrix, maxSize)
      await copyImageBlob(blobObject.data)
    },
    copyImageBlob,
  }
}
