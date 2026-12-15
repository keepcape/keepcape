import type { SimpleMatrix } from '@foxycape/core/kernal'
import { copyImage, getBlob } from '@foxycape/core/kernal/html/image'
import { notifyImageSaved } from '@/fileVisitor'
import { getHostContext, hasHostContext } from '@/hostContext'
import { downloadBlob } from './dom'
import { transcodeImageToPng } from './exportImageBlob'

export const saveExportedImage = async (fileName: string, blob: Blob) => {
  try {
    if (!hasHostContext()) {
      await downloadBlob(fileName, blob)
      notifyImageSaved(true)
      return true
    }
    const url = await getHostContext().fileVisitor.saveFile(blob, fileName)
    if (!url) {
      return false
    }
    notifyImageSaved(true)
    return true
  } catch {
    notifyImageSaved(false)
    return false
  }
}

export const copyExportedImage = async (
  image: ImageBitmapSource | string,
  matrix?: SimpleMatrix,
  maxSize?: number,
) => {
  if (!hasHostContext()) {
    await copyImage(image, matrix, maxSize)
    return
  }
  const blobObject = await getBlob(image, matrix, maxSize)
  await copyImageBlob(blobObject.data)
}

/** Write `data` when the clipboard accepts its type. Otherwise convert to PNG first. */
export const copyImageBlob = async (data: Blob) => {
  if (!hasHostContext()) {
    await copyImage(data)
    return
  }
  const clipboard = getHostContext().clipboard
  const mimeType = data.type || 'image/png'
  const blob = clipboard.supportsImageType(mimeType) ? data : await transcodeImageToPng(data)
  await clipboard.writeImage(blob)
}
