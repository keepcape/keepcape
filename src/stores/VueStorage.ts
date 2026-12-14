import type { ICoverStorage } from '@/storage/ICoverStorage'
import type { IDeletedItemStorage } from '@/storage/IDeletedItemStorage'
import type { IReadingProgressStore } from '@/storage/IReadingProgressStore'
import type { IFolderStorage } from '@/storage/IFolderStorage'
import type { IImageSizeStorage } from '@/storage/IImageSizeStorage'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { ILlmChatStorage } from '@/storage/ILlmChatStorage'
import type { IMarkStorage } from '@/storage/IMarkStorage'
import type { IResourceStorage } from '@/storage/IResourceStorage'
import type { ISegmentSummaryStorage } from '@/storage/ISegmentSummaryStorage'
import type { IStorage } from '@/storage/IStorage'
import type { IExplainStorage } from '@/storage/IExplainStorage'
import type { ILookupStorage } from '@/storage/ILookupStorage'
import type { IFulltextTranslationStorage } from '@/storage/IFulltextTranslationStorage'
import type { ITranslateStorage } from '@/storage/ITranslateStorage'
import type { IExternalOpenOfferStorage } from '@/storage/IExternalOpenOfferStorage'
import type { IReadingBackgroundStorage } from '@/storage/IReadingBackgroundStorage'
import type { IBookGlossaryStorage } from '@/storage/IBookGlossaryStorage'
import type { IMemberFeatureTrialStorage } from '@/storage/IMemberFeatureTrialStorage'
import type { SyncMeta } from '@/storage/SyncMeta'
import { VueKVStorage } from './vue/VueKVStorage'
import { VueLlmChatStorage } from './vue/VueLlmChatStorage'
import { VueMarkStorage } from './vue/VueMarkStorage'
import { VueResourceStorage } from './vue/VueResourceStorage'
import { VueFolderStorage } from './vue/VueFolderStorage'
import { VueSegmentSummaryStorage } from './vue/VueSegmentSummaryStorage'
import { VueExplainStorage } from './vue/VueExplainStorage'
import { VueLookupStorage } from './vue/VueLookupStorage'
import { VueFulltextTranslationStorage } from './vue/VueFulltextTranslationStorage'
import { VueReadingProgressStorage } from './vue/VueReadingProgressStorage'
import { VueReadingBackgroundStorage } from './vue/VueReadingBackgroundStorage'
import { VueBookGlossaryStorage } from './vue/VueBookGlossaryStorage'
import { VueTranslateStorage } from './vue/VueTranslateStorage'
import {
  toStorageValue,
  type StorageOrigin,
  type TableDataChangeAction,
  type TableDataChangePayload,
  type VueStorageOptions,
} from './vue/vueStorageShared'

export type { StorageOrigin, TableDataChangeAction }
export type { TableDataChangePayload, VueStorageOptions }
export type { SyncMeta }
export { toStorageValue }

/**
 * Vue-aware {@link IStorage} decorator.
 * Composes Vue-aware KV, mark, translate, fulltext translation, LLM chat and segment-summary stores.
 */
export class VueStorage implements IStorage {
  readonly kv: IKVStorage
  readonly mark: IMarkStorage
  readonly translate: ITranslateStorage
  readonly explain: IExplainStorage
  readonly lookup: ILookupStorage
  readonly fulltextTranslation: IFulltextTranslationStorage
  readonly llmChat: ILlmChatStorage
  readonly segmentSummary: ISegmentSummaryStorage
  readonly resource: IResourceStorage
  readonly imageSize: IImageSizeStorage
  readonly cover: ICoverStorage
  readonly readingProgress: IReadingProgressStore
  readonly folder: IFolderStorage
  readonly deletedItem: IDeletedItemStorage
  readonly externalOpenOffer: IExternalOpenOfferStorage
  readonly readingBackground: IReadingBackgroundStorage
  readonly bookGlossary: IBookGlossaryStorage
  readonly memberFeatureTrial: IMemberFeatureTrialStorage

  constructor(
    private readonly storage: IStorage,
    options: VueStorageOptions = {},
  ) {
    this.kv = new VueKVStorage(storage.kv, options)
    this.mark = new VueMarkStorage(storage.mark, this.kv, options)
    this.translate = new VueTranslateStorage(storage.translate, this.kv, options)
    this.explain = new VueExplainStorage(storage.explain, this.kv, options)
    this.lookup = new VueLookupStorage(storage.lookup, this.kv, options)
    this.fulltextTranslation = new VueFulltextTranslationStorage(
      storage.fulltextTranslation,
      this.kv,
      options,
    )
    this.llmChat = new VueLlmChatStorage(storage.llmChat, this.kv, options)
    this.segmentSummary = new VueSegmentSummaryStorage(storage.segmentSummary, this.kv, options)
    this.resource = new VueResourceStorage(storage.resource, this.kv, options)
    this.imageSize = storage.imageSize
    this.cover = storage.cover
    this.readingProgress = new VueReadingProgressStorage(storage.readingProgress, this.kv, options)
    this.folder = new VueFolderStorage(storage.folder, this.kv, options)
    this.deletedItem = storage.deletedItem
    this.externalOpenOffer = storage.externalOpenOffer
    this.readingBackground = new VueReadingBackgroundStorage(storage.readingBackground, this.kv, options)
    this.bookGlossary = new VueBookGlossaryStorage(storage.bookGlossary, storage.kv, this.kv, options)
    this.memberFeatureTrial = storage.memberFeatureTrial
  }

  get dbName() {
    return this.storage.dbName
  }

  dispose = () => this.storage.dispose()
}
