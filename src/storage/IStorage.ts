import type { IDisposable } from '@foxycape/core/kernal'
import type { ICoverStorage } from './ICoverStorage'
import type { IDeletedItemStorage } from './IDeletedItemStorage'
import type { IReadingProgressStore } from './IReadingProgressStore'
import type { IFolderStorage } from './IFolderStorage'
import type { IImageSizeStorage } from './IImageSizeStorage'
import type { IKVStorage } from './IKVStorage'
import type { ILlmChatStorage } from './ILlmChatStorage'
import type { IMarkStorage } from './IMarkStorage'
import type { IResourceStorage } from './IResourceStorage'
import type { ISegmentSummaryStorage } from './ISegmentSummaryStorage'
import type { IExplainStorage } from './IExplainStorage'
import type { ILookupStorage } from './ILookupStorage'
import type { IFulltextTranslationStorage } from './IFulltextTranslationStorage'
import type { ITranslateStorage } from './ITranslateStorage'
import type { IExternalOpenOfferStorage } from './IExternalOpenOfferStorage'
import type { IReadingBackgroundStorage } from './IReadingBackgroundStorage'
import type { IBookGlossaryStorage } from './IBookGlossaryStorage'
import type { IMemberFeatureTrialStorage } from './IMemberFeatureTrialStorage'

export type StorageOrigin = 'local' | 'server'

export interface IStorage extends IDisposable {
  readonly dbName: string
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
}

export class DataStorageOptions {
  /**Database name. If not specified, the default database name is used. */
  dbName?: string
}

export type DataSearchOptions = {
  ownerId: string
  /** Search keyword. */
  keyword: string
  /** Page number. */
  page?: number
  pageSize?: number
  /** Whether to require the total count of the search results. */
  requireTotal?: boolean
}
