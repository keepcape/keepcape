/** Cross-platform image binary input (no Web-only canvas / bitmap types). */
export type ImageBinary = Blob | ArrayBuffer | Uint8Array

/** Cross-platform image source: binary data or URL string. */
export type ImageSource = ImageBinary | string

export type ImageSize = {
  width: number
  height: number
}

export type ImageZipEntry = {
  name: string
  data: ImageBinary
}

export type ImageOutputOptions = {
  /** Output MIME type, e.g. image/jpeg or image/png. */
  type?: string
  /** Output quality in the range 0.1–1. */
  quality?: number
}

export type ResizeImageOptions = {
  /** Output quality in the range 0.1–1. */
  quality?: number
  /** Output MIME type, e.g. image/jpeg or image/png. */
  mimetype?: string
  /**
   * When true, after fitting into the target box, if one side is shorter than
   * its target and the source is large enough on that side, rescale so that
   * side meets the target. The other side may exceed the target.
   */
  meetMinSide?: boolean
}

/**
 * Cross-platform image processing surface.
 * Implementations must accept only portable inputs (Blob / ArrayBuffer / Uint8Array / URL string).
 */
export type IImage = {
  /**
   * Resize an image to fit within the given dimensions (keeps aspect ratio).
   * @param image Image binary or URL string.
   * @param targetWidth Target max width in pixels.
   * @param targetHeight Target max height in pixels.
   * @param options Output quality, MIME type, and optional min-side fitting.
   */
  resizeImage: (
    image: ImageSource,
    targetWidth: number,
    targetHeight: number,
    options?: ResizeImageOptions,
  ) => Promise<Blob>

  /**
   * Get the pixel size of an image.
   * @param image Image binary or URL string.
   */
  getImageSize: (image: ImageSource) => Promise<ImageSize>

  /**
   * Compress an image (JPEG / PNG).
   * @param data Image binary.
   * @param quality Optional output quality in the range 0.1–1.
   */
  compressImage: (data: ImageBinary, quality?: number) => Promise<Blob>

  /**
   * Encode BGRA pixel data as a PNG Blob.
   * Suitable for PDFium REVERSE_BYTE_ORDER output (no R/B swap needed).
   * @param width Bitmap width in pixels.
   * @param height Bitmap height in pixels.
   * @param data BGRA pixel buffer (at least width * height * 4 bytes).
   */
  bitmapBgraToPng: (width: number, height: number, data: Uint8Array) => Promise<Blob>

  /**
   * Pack image files into a ZIP archive.
   * @param files Named image binaries to pack.
   */
  packImagesToZip: (files: ImageZipEntry[]) => Promise<Blob>
}
