import Dexie from 'dexie'
import { DexieBookGlossaryStorage } from './dexie/DexieBookGlossaryStorage'
import { DexieDeviceSignKeyStorage } from './dexie/DexieDeviceSignKeyStorage'
import { DexieCoverStorage } from './dexie/DexieCoverStorage'
import { FileCoverStorage } from './FileCoverStorage'
import type { IFileVisitor } from '@/fileVisitor/IFileVisitor'
import { DexieReadingBackgroundStorage } from './dexie/DexieReadingBackgroundStorage'
import { DexieDeletedItemStorage } from './dexie/DexieDeletedItemStorage'
import { DexieExternalOpenOfferStorage } from './dexie/DexieExternalOpenOfferStorage'
import { DexieReadingProgressStorage } from './dexie/DexieReadingProgressStorage'
import { DexieFolderStorage } from './dexie/DexieFolderStorage'
import { DexieImageSizeStorage } from './dexie/DexieImageSizeStorage'
import { DexieLlmChatStorage } from './dexie/DexieLlmChatStorage'
import { DexieMarkStorage } from './dexie/DexieMarkStorage'
import { DexieResourceStorage } from './dexie/DexieResourceStorage'
import { DexieSegmentSummaryStorage } from './dexie/DexieSegmentSummaryStorage'
import { DexieExplainStorage } from './dexie/DexieExplainStorage'
import { DexieLookupStorage } from './dexie/DexieLookupStorage'
import { DexieFulltextTranslationStorage } from './dexie/DexieFulltextTranslationStorage'
import { DexieTranslateStorage } from './dexie/DexieTranslateStorage'
import { KVStorage } from './dexie/KVStorage'
import type { IDeletedItemStorage } from './IDeletedItemStorage'
import type { BookGlossaryRow } from './dexie/DexieBookGlossaryStorage'
import type { ReadingBackgroundRow } from './dexie/DexieReadingBackgroundStorage'
import type { ExternalOpenOffer, IExternalOpenOfferStorage } from './IExternalOpenOfferStorage'
import type { IBookGlossaryStorage } from './IBookGlossaryStorage'
import type { IDeviceSignKeyStorage } from './IDeviceSignKeyStorage'
import type { IReadingBackgroundStorage } from './IReadingBackgroundStorage'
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
import { DataStorageOptions, type IStorage } from './IStorage'
import { KeepcapeDatabase } from './KeepcapeDatabase'
import { TableNames } from './TableNames'

/**
 * Web {@link IStorage} backed by Dexie.
 * Composes KV, marks, translates, fulltext translations and LLM chat stores on a shared database.
 */
export class WebStorage implements IStorage {
  private readonly defaultDbName: string
  private db: KeepcapeDatabase
  private disposed = false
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
  readonly cover: FileCoverStorage
  readonly readingProgress: IReadingProgressStore
  readonly folder: IFolderStorage
  readonly deletedItem: IDeletedItemStorage
  readonly externalOpenOffer: IExternalOpenOfferStorage
  readonly readingBackground: IReadingBackgroundStorage
  readonly bookGlossary: IBookGlossaryStorage
  readonly deviceSignKey: IDeviceSignKeyStorage

  constructor(options?: DataStorageOptions) {
    this.defaultDbName = options?.dbName ?? 'keepcape'
    this.db = new KeepcapeDatabase(this.defaultDbName)
    this.kv = new KVStorage(() => (this.disposed ? undefined : this.db.kv))
    this.mark = new DexieMarkStorage(() => (this.disposed ? undefined : this.db.marks))
    this.translate = new DexieTranslateStorage(() => (this.disposed ? undefined : this.db.translates))
    this.explain = new DexieExplainStorage(() => (this.disposed ? undefined : this.db.explains))
    this.lookup = new DexieLookupStorage(() => (this.disposed ? undefined : this.db.lookups))
    this.fulltextTranslation = new DexieFulltextTranslationStorage(() =>
      this.disposed ? undefined : this.db.fulltextTranslations,
    )
    this.llmChat = new DexieLlmChatStorage(
      () => (this.disposed ? undefined : this.db.llmChats),
      () => (this.disposed ? undefined : this.db.llmMessages),
      () => (this.disposed ? undefined : this.db.llmChatResources),
      () => (this.disposed ? undefined : this.db.llmLastChats),
    )
    this.segmentSummary = new DexieSegmentSummaryStorage(() =>
      this.disposed ? undefined : this.db.segmentSummaries,
    )
    this.resource = new DexieResourceStorage(() =>
      this.disposed ? undefined : this.db.resources,
    )
    this.imageSize = new DexieImageSizeStorage(() =>
      this.disposed ? undefined : this.db.imageSizes,
    )
    this.cover = new FileCoverStorage(
      new DexieCoverStorage(() => (this.disposed ? undefined : this.db.covers)),
    )
    this.readingProgress = new DexieReadingProgressStorage(() =>
      this.disposed ? undefined : this.db.readingprogress,
    )
    this.folder = new DexieFolderStorage(() =>
      this.disposed ? undefined : this.db.folders,
    )
    this.deletedItem = new DexieDeletedItemStorage(() =>
      this.disposed ? undefined : this.db.table(TableNames.DeletedItemsTableName),
    )
    this.externalOpenOffer = new DexieExternalOpenOfferStorage(() =>
      this.disposed
        ? undefined
        : this.db.table<ExternalOpenOffer, [string, string]>(TableNames.ExternalOpenOffersTableName),
    )
    this.readingBackground = new DexieReadingBackgroundStorage(() =>
      this.disposed
        ? undefined
        : this.db.table<ReadingBackgroundRow, [string, string]>(TableNames.ReadingContextsTableName),
    )
    this.bookGlossary = new DexieBookGlossaryStorage(() =>
      this.disposed
        ? undefined
        : this.db.table<BookGlossaryRow, [string, string, string]>(TableNames.BookGlossaryTableName),
    )
    this.deviceSignKey = new DexieDeviceSignKeyStorage(() =>
      this.disposed ? undefined : this.db.deviceSignKeys,
    )
  }

  get dbName(): string {
    return this.defaultDbName
  }

  bindFileVisitor = (fileVisitor: IFileVisitor) => {
    this.cover.bindFileVisitor(fileVisitor)
  }

  bindFileVisitorLoader = (loader: () => Promise<IFileVisitor>) => {
    this.cover.bindFileVisitorLoader(loader)
  }

  async dropDb(): Promise<void> {
    if (this.disposed) {
      return
    }
    this.db.close()
    await Dexie.delete(this.defaultDbName)
    if (this.disposed) {
      return
    }
    this.db = new KeepcapeDatabase(this.defaultDbName)
  }

  async dispose(): Promise<void> {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.db.close()
  }
}
