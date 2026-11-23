import type { SimpleMatrix } from '@foxycape/core/kernal'
import { copyImage, getBlob } from '@foxycape/core/kernal/html/image'
import { notifyImageSaved } from '@/fileVisitor'
import { getHostContext, hasHostContext } from '@/hostContext'
import { downloadBlob } from './dom'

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
  const copyNative = hasHostContext() ? getHostContext().copyImageToClipboard : undefined
  if (copyNative) {
    const blobObject = await getBlob(image, matrix, maxSize)
    await copyNative(blobObject.data)
    return
  }
  await copyImage(image, matrix, maxSize)
}
