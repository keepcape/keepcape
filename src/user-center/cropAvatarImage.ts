export const AVATAR_CROP_OUTPUT_SIZE = 256
export const AVATAR_CROP_MAX_ZOOM = 4

export type AvatarCropRect = {
  x: number
  y: number
  size: number
}

export type AvatarCropTransform = {
  offsetX: number
  offsetY: number
  scale: number
}

export const computeCoverScale = (imageWidth: number, imageHeight: number, boxSize: number) => {
  if (imageWidth <= 0 || imageHeight <= 0 || boxSize <= 0) {
    return 1
  }
  return Math.max(boxSize / imageWidth, boxSize / imageHeight)
}

export const clampAvatarCropOffset = (
  offsetX: number,
  offsetY: number,
  imageWidth: number,
  imageHeight: number,
  scale: number,
  boxSize: number,
) => {
  const displayWidth = imageWidth * scale
  const displayHeight = imageHeight * scale
  const minX = Math.min(0, boxSize - displayWidth)
  const minY = Math.min(0, boxSize - displayHeight)
  return {
    offsetX: Math.min(0, Math.max(minX, offsetX)),
    offsetY: Math.min(0, Math.max(minY, offsetY)),
  }
}

export const createCoverTransform = (
  imageWidth: number,
  imageHeight: number,
  boxSize: number,
): AvatarCropTransform => {
  const scale = computeCoverScale(imageWidth, imageHeight, boxSize)
  return {
    scale,
    ...clampAvatarCropOffset(
      (boxSize - imageWidth * scale) / 2,
      (boxSize - imageHeight * scale) / 2,
      imageWidth,
      imageHeight,
      scale,
      boxSize,
    ),
  }
}

export const applyAvatarCropScale = (
  transform: AvatarCropTransform,
  nextScale: number,
  imageWidth: number,
  imageHeight: number,
  boxSize: number,
): AvatarCropTransform => {
  const minScale = computeCoverScale(imageWidth, imageHeight, boxSize)
  const scale = Math.min(minScale * AVATAR_CROP_MAX_ZOOM, Math.max(minScale, nextScale))
  const currentScale = transform.scale > 0 ? transform.scale : minScale
  const center = boxSize / 2
  const imageX = (center - transform.offsetX) / currentScale
  const imageY = (center - transform.offsetY) / currentScale
  return {
    scale,
    ...clampAvatarCropOffset(
      center - imageX * scale,
      center - imageY * scale,
      imageWidth,
      imageHeight,
      scale,
      boxSize,
    ),
  }
}

export const computeAvatarCropRect = (
  imageWidth: number,
  imageHeight: number,
  transform: AvatarCropTransform,
  boxSize: number,
): AvatarCropRect => {
  const scale = transform.scale > 0 ? transform.scale : 1
  const size = Math.min(imageWidth, imageHeight, Math.max(1, boxSize / scale))
  const x = Math.min(Math.max(imageWidth - size, 0), Math.max(0, -transform.offsetX / scale))
  const y = Math.min(Math.max(imageHeight - size, 0), Math.max(0, -transform.offsetY / scale))
  return { x, y, size }
}

export const cropAvatarImage = async (
  image: CanvasImageSource,
  rect: AvatarCropRect,
  outputSize = AVATAR_CROP_OUTPUT_SIZE,
): Promise<Blob> => {
  const canvas = document.createElement('canvas')
  canvas.width = outputSize
  canvas.height = outputSize
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('Failed to crop avatar')
  }
  context.drawImage(image, rect.x, rect.y, rect.size, rect.size, 0, 0, outputSize, outputSize)
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', 0.9)
  })
  if (!blob?.size) {
    throw new Error('Failed to crop avatar')
  }
  return blob
}
