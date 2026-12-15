export { HtmlImageController } from './HtmlImageController'
export { HtmlImageLoader } from './imageLoader/HtmlImageLoader'
export { StoredHtmlImageLoader } from './StoredHtmlImageLoader'
export type { HtmlImageSizeOwnerIdSource } from './StoredHtmlImageLoader'
export type {
  IImageSizeStorage as IHtmlImageSizeStorage,
  StoredImageSizes as StoredHtmlImageSizes,
} from '@/storage/IImageSizeStorage'
export {
  collectHtmlDocImages,
  collectHtmlDocumentImages,
  collectHtmlRendererImages,
  createHtmlImageDescriptor,
} from './collectHtmlImages'
export type { ProbeImageSize } from './collectHtmlImages'
