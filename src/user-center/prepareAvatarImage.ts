import type { IGlobalWorker } from '@/workers'

export const AVATAR_MAX_EDGE = 256

export const prepareAvatarImage = async (
  file: Blob,
  worker: IGlobalWorker,
  fileName = 'avatar.jpg',
) => {
  const size = await worker.getImageSize(file)
  if (size.width <= AVATAR_MAX_EDGE && size.height <= AVATAR_MAX_EDGE) {
    return { blob: file, fileName }
  }
  const blob = await worker.resizeImage(file, AVATAR_MAX_EDGE, AVATAR_MAX_EDGE, {
    quality: 0.9,
    mimetype: 'image/jpeg',
  })
  if (!blob?.size) {
    throw new Error('Failed to resize avatar')
  }
  const baseName = fileName.replace(/\.[^./\\]+$/, '').trim() || 'avatar'
  return { blob, fileName: `${baseName}.jpg` }
}
