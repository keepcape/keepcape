import type { SimpleMatrix } from '@foxycape/core/kernal'

export type ExportedImageBlob = {
  data: Blob
  extension: string
}

const JPEG_QUALITY = 0.92

const normalizeMime = (mime: string | undefined) => (mime ?? '').split(';')[0].trim().toLowerCase()

export const extensionForImageMime = (mime: string | undefined) => {
  switch (normalizeMime(mime)) {
    case 'image/jpeg':
    case 'image/jpg':
      return '.jpg'
    case 'image/png':
      return '.png'
    case 'image/webp':
      return '.webp'
    case 'image/gif':
      return '.gif'
    case 'image/svg+xml':
      return '.svg'
    default:
      return '.png'
  }
}

/** JPEG stays JPEG. Formats that can carry transparency stay PNG. Unknown bitmaps follow the pixel scan. */
export const chooseExportMime = (sourceMime: string | undefined, hasTransparentPixel: boolean) => {
  switch (normalizeMime(sourceMime)) {
    case 'image/jpeg':
    case 'image/jpg':
      return 'image/jpeg'
    case 'image/png':
    case 'image/webp':
    case 'image/gif':
    case 'image/svg+xml':
      return 'image/png'
    default:
      return hasTransparentPixel ? 'image/png' : 'image/jpeg'
  }
}

const drawableSize = (source: CanvasImageSource) => {
  if (source instanceof HTMLImageElement) {
    return { width: source.naturalWidth || source.width, height: source.naturalHeight || source.height }
  }
  if (typeof SVGImageElement !== 'undefined' && source instanceof SVGImageElement) {
    return {
      width: source.width?.baseVal?.value || 0,
      height: source.height?.baseVal?.value || 0,
    }
  }
  if (source instanceof HTMLVideoElement) {
    return { width: source.videoWidth, height: source.videoHeight }
  }
  const sized = source as ImageBitmap
  return { width: sized.width, height: sized.height }
}

const canvasToBlob = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('canvas toBlob failed'))
          return
        }
        resolve(blob)
      },
      type,
      type === 'image/jpeg' ? JPEG_QUALITY : undefined,
    )
  })

export const canvasHasTransparentPixel = (canvas: HTMLCanvasElement) => {
  if (canvas.width <= 0 || canvas.height <= 0) {
    return false
  }
  const context = canvas.getContext('2d')
  if (!context) {
    return true
  }
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] !== 255) {
      return true
    }
  }
  return false
}

const drawTransformed = (
  source: CanvasImageSource,
  matrix: SimpleMatrix | undefined,
  degree: number,
) => {
  const normalized = ((degree % 360) + 360) % 360
  const { width, height } = drawableSize(source)
  if (width <= 0 || height <= 0) {
    throw new Error('Image not found')
  }
  const flipped = document.createElement('canvas')
  flipped.width = width
  flipped.height = height
  const flipContext = flipped.getContext('2d')
  if (!flipContext) {
    throw new Error('Canvas not supported')
  }
  if (matrix) {
    const x = matrix.a < 0 ? Math.abs(matrix.a) * width : 0
    const y = matrix.d < 0 ? Math.abs(matrix.d) * height : 0
    flipContext.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, x, y)
  }
  flipContext.drawImage(source, 0, 0, width, height)
  if (normalized === 0) {
    return flipped
  }
  const quarter = normalized === 90 || normalized === 270
  const rotated = document.createElement('canvas')
  rotated.width = quarter ? height : width
  rotated.height = quarter ? width : height
  const rotateContext = rotated.getContext('2d')
  if (!rotateContext) {
    throw new Error('Canvas not supported')
  }
  rotateContext.translate(rotated.width / 2, rotated.height / 2)
  rotateContext.rotate((normalized * Math.PI) / 180)
  rotateContext.drawImage(flipped, -width / 2, -height / 2, width, height)
  return rotated
}

const encodeDrawable = async (
  source: CanvasImageSource,
  matrix: SimpleMatrix | undefined,
  degree: number,
  sourceMime: string | undefined,
) => {
  const canvas = drawTransformed(source, matrix, degree)
  const mime = chooseExportMime(sourceMime, !sourceMime && canvasHasTransparentPixel(canvas))
  const data = await canvasToBlob(canvas, mime)
  return { data, extension: extensionForImageMime(mime) }
}

/**
 * Share and download bytes. A URL with no flip and no rotation is returned as stored.
 * Anything else is drawn once and encoded as JPEG or PNG.
 */
export const encodeViewerImage = async (
  source: CanvasImageSource | string,
  matrix?: SimpleMatrix,
  degree = 0,
): Promise<ExportedImageBlob> => {
  const normalized = ((degree % 360) + 360) % 360
  if (typeof source === 'string') {
    const response = await fetch(source)
    if (!response.ok) {
      throw new Error('Image not found')
    }
    const original = await response.blob()
    if (!original.size) {
      throw new Error('Image not found')
    }
    if (!matrix && normalized === 0) {
      return { data: original, extension: extensionForImageMime(original.type) }
    }
    const bitmap = await createImageBitmap(original)
    try {
      return await encodeDrawable(bitmap, matrix, normalized, original.type)
    } finally {
      bitmap.close()
    }
  }
  if (!matrix && normalized === 0) {
    return encodeDrawable(source, undefined, 0, undefined)
  }
  return encodeDrawable(source, matrix, normalized, undefined)
}

export const transcodeImageToPng = async (data: Blob) => {
  const bitmap = await createImageBitmap(data)
  try {
    const encoded = await encodeDrawable(bitmap, undefined, 0, 'image/png')
    return encoded.data
  } finally {
    bitmap.close()
  }
}
