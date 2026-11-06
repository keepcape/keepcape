import type { ExtractImageOptions, ImageDescriptor } from '@foxycape/core/kernal'
import type { PdfImageDecodeOptions } from './PdfImageExtractor'

/**
 * Narrow image extraction API implemented by CustomPdfRenderer (not on IPdfRenderer).
 */
export type IPdfImageSource = {
  getImage(
    pageNumber: number,
    objId: string,
    options?: PdfImageDecodeOptions,
  ): Promise<ImageBitmap | HTMLCanvasElement | null>

  getImages?(
    options?: ExtractImageOptions,
    callback?: (url: string, images: ImageDescriptor[]) => void,
  ): Promise<ImageDescriptor[]>
}
