import { convertArrayBufferToBase64 } from '@foxycape/core/kernal/common/buffer'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'

export const CHAT_IMAGE_MAX_COUNT = 6
export const CHAT_IMAGE_MAX_EDGE = 20 * 28
export const CHAT_IMAGE_ACCEPT = '.png,.jpg,.jpeg'

export type PreparedChatImage = {
  key: string
  dataUrl: string
}

export type ChatImagePorts = Pick<
  IGlobalWorker,
  'getImageSize' | 'resizeImage' | 'compressImage' | 'computeFileHash'
>

const formatInputImageSize = (width: number, height: number) => ({
  width: Math.min(Math.round(width / 28) * 28 || 28, CHAT_IMAGE_MAX_EDGE),
  height: Math.min(Math.round(height / 28) * 28 || 28, CHAT_IMAGE_MAX_EDGE),
})

export const isChatImageFile = (file: File) => {
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  return (
    name.endsWith('.png') ||
    name.endsWith('.jpg') ||
    name.endsWith('.jpeg') ||
    type === 'image/png' ||
    type === 'image/jpeg'
  )
}

export const prepareChatImageFromBlob = async (
  worker: ChatImagePorts,
  blob: Blob,
  name = 'image',
): Promise<PreparedChatImage> => {
  const type = blob.type || 'image/png'
  const extension = type === 'image/jpeg' ? 'jpg' : type.split('/')[1] || 'png'
  const file = new File([blob], `${name}.${extension}`, { type })
  return prepareChatImage(worker, file)
}

export const prepareChatImage = async (
  worker: ChatImagePorts,
  file: File,
): Promise<PreparedChatImage> => {
  const size = await worker.getImageSize(file)
  const target = formatInputImageSize(size.width, size.height)
  const needsResize = size.width > CHAT_IMAGE_MAX_EDGE || size.height > CHAT_IMAGE_MAX_EDGE
  const resized = needsResize
    ? await worker.resizeImage(file, target.width, target.height)
    : file
  const compressed = await worker.compressImage(resized)
  const chosen = compressed.size > resized.size ? resized : compressed
  const dataUrl = await convertArrayBufferToBase64(chosen, true)
  const key = await worker.computeFileHash(chosen)
  return { key, dataUrl }
}
