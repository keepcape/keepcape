import type { SimpleMatrix } from '@foxycape/core/kernal'
import { copyImage, getBlob } from '@foxycape/core/kernal/html/image'
import { notifySavedFile } from '@/fileVisitor'
import { getHostContext, hasHostContext } from '@/hostContext'
import { downloadBlob } from './dom'

export const saveExportedImage = async (fileName: string, blob: Blob) => {
  if (!hasHostContext()) {
    await downloadBlob(fileName, blob)
    return
  }
  const url = await getHostContext().fileVisitor.saveFile(blob, fileName, {
    allowAppendRandomSuffix: true,
  })
  notifySavedFile(url)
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
