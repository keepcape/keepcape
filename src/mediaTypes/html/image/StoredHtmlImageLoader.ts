import type { IDocument, IDocumentsProvider } from '@foxycape/core/kernal'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import type { IRendererViewport } from '@foxycape/core/kernal/IRendererViewport'
import type { HtmlOptions } from '@foxycape/core/mediaTypes/html/HtmlOptions'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import { HtmlImageLoader } from '@foxycape/core/mediaTypes/html/renderer/image/HtmlImageLoader'
import type { ImageSizeDescriptor } from '@foxycape/core/mediaTypes/html/renderer/image/IHtmlImageLoader'
import type { HtmlLayoutMetrics } from '@foxycape/core/mediaTypes/html/renderer/layout/HtmlLayoutMetrics'
import type { IImageSizeStorage, StoredImageSizes } from '@/storage/IImageSizeStorage'

export type HtmlImageSizeOwnerIdSource = () => Promise<string | undefined>

/**
 * {@link HtmlImageLoader} that stores probed image sizes by ownerId / simpleId / document url.
 */
export class StoredHtmlImageLoader extends HtmlImageLoader {
  constructor(
    documentsProvider: IDocumentsProvider<IHtmlDocument>,
    rendererViewport: IRendererViewport<HtmlLayoutMetrics>,
    htmlOptions: HtmlOptions,
    private readonly imageSizeStorage: IImageSizeStorage,
    private readonly getOwnerId: HtmlImageSizeOwnerIdSource,
  ) {
    super(documentsProvider, rendererViewport, htmlOptions)
  }

  override async loadImageSizes(doc: IDocument): Promise<ImageSizeDescriptor[]> {
    const record = await this.readRecord(doc)
    return record?.sizes ?? []
  }

  override async persistImageSizes(doc: IDocument, sizes: ImageSizeDescriptor[]): Promise<void> {
    const key = await this.getRecordKey(doc)
    if (!key) {
      return
    }
    const incoming = this.filterSizes(sizes)
    if (incoming.length === 0) {
      return
    }
    const existing = await this.imageSizeStorage.get(key.ownerId, key.simpleId, key.url)
    const merged = this.mergeSizes(existing?.sizes, incoming)
    const record: StoredImageSizes = {
      ownerId: key.ownerId,
      simpleId: key.simpleId,
      url: key.url,
      sizes: merged,
    }
    await this.imageSizeStorage.put(key.ownerId, record)
  }

  private readRecord = async (doc: IDocument): Promise<StoredImageSizes | undefined> => {
    const key = await this.getRecordKey(doc)
    if (!key) {
      return undefined
    }
    return this.imageSizeStorage.get(key.ownerId, key.simpleId, key.url)
  }

  private getRecordKey = async (
    doc: IDocument,
  ): Promise<{ ownerId: string; simpleId: string; url: string } | undefined> => {
    const simpleId = doc.owner.context?.id
    if (isNullOrWhiteSpace(simpleId)) {
      return undefined
    }
    const ownerId = (await this.getOwnerId()) ?? ''
    return {
      ownerId,
      simpleId,
      url: doc.url ?? '',
    }
  }

  private filterSizes = (sizes: ImageSizeDescriptor[]): ImageSizeDescriptor[] =>
    sizes.filter((item) => !isNullOrWhiteSpace(item.url) && item.width > 0)

  private mergeSizes = (
    existing: ImageSizeDescriptor[] | undefined,
    incoming: ImageSizeDescriptor[],
  ): ImageSizeDescriptor[] => {
    const merged = new Map<string, ImageSizeDescriptor>()
    for (const item of existing ?? []) {
      if (!isNullOrWhiteSpace(item.url)) {
        merged.set(item.url, item)
      }
    }
    for (const item of incoming) {
      merged.set(item.url, item)
    }
    return Array.from(merged.values())
  }
}
