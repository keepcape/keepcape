import Dexie, { type Table } from 'dexie'
import type { LlmChat, LlmMessage } from '@/ai/chat/types'
import type { BookshelfFolder } from '@/bookshelf/types'
import type { Resource, ResourceCover } from '@/resource'
import type { ExplainMark } from '@/fulltext-translate/unstuck/explainMark'
import type { LookupMark } from '@/fulltext-translate/unstuck/lookupMark'
import type { Mark } from '@/services/mark/Mark'
import { TableNames } from '@/stores/TableNames'
import type { TranslateMark } from '@/services/translator/TranslateMark'
import type { ReadingProgressRow } from './dexie/DexieReadingProgressStorage'
import type { SegmentSummaryRow } from './dexie/DexieSegmentSummaryStorage'
import type { FulltextTranslationRow } from './dexie/DexieFulltextTranslationStorage'
import type { StoredImageSizes } from './IImageSizeStorage'
import type { LlmLastChat } from './ILlmChatStorage'
import type { Syncable } from './SyncMeta'

type KvRow = {
  tableName: string
  key: string
  data: unknown
}

type ChatResourceRow = {
  ownerId: string
  simpleId: string
  chatId: string
}

export type SignKeyRow = {
  id: string
  privateKeyPkcs8: string
  publicKeySpki: string
}

export class KeepcapeDatabase extends Dexie {
  kv!: Table<KvRow, [string, string]>
  marks!: Table<Syncable<Mark> & { ownerId: string }, [string, string]>
  translates!: Table<Syncable<TranslateMark> & { ownerId: string }, [string, string]>
  explains!: Table<Syncable<ExplainMark> & { ownerId: string }, [string, string]>
  lookups!: Table<Syncable<LookupMark> & { ownerId: string }, [string, string]>
  llmChats!: Table<Syncable<LlmChat> & { ownerId: string }, [string, string]>
  llmChatResources!: Table<ChatResourceRow, [string, string, string]>
  llmMessages!: Table<Syncable<LlmMessage> & { ownerId: string }, [string, string]>
  llmLastChats!: Table<LlmLastChat & { ownerId: string }, [string, string]>
  segmentSummaries!: Table<SegmentSummaryRow, [string, string, string]>
  resources!: Table<Resource & { ownerId: string; id: number }, number>
  imageSizes!: Table<StoredImageSizes, [string, string, string]>
  covers!: Table<ResourceCover & { ownerId: string; simpleId: string }, [string, string]>
  readingprogress!: Table<ReadingProgressRow, [string, string]>
  folders!: Table<BookshelfFolder & { ownerId: string; id: string; parentId: string }, [string, string]>
  fulltextTranslations!: Table<FulltextTranslationRow, [string, string]>
  deviceSignKeys!: Table<SignKeyRow, string>

  constructor(dbName: string) {
    super(dbName)
    this.version(1).stores({
      kv: '[tableName+key], tableName',
      marks: '[ownerId+markId], [ownerId+simpleId+url], [ownerId+type]',
      translates: '[ownerId+markId], [ownerId+simpleId+url]',
      explains: '[ownerId+markId], [ownerId+simpleId]',
      llmChats: '[ownerId+id], [ownerId+updatedAt]',
      llmChatResources: '[ownerId+simpleId+chatId], [ownerId+chatId]',
      llmMessages: '[ownerId+id], [ownerId+chatId]',
      llmLastChats: '[ownerId+simpleId]',
      segmentSummaries:
        '[ownerId+simpleId+segmentId], [ownerId+simpleId+isFinished], [ownerId+simpleId+isError], [ownerId+simpleId+sequence]',
      resources:
        '++id, ownerId, [ownerId+resourceId], [ownerId+simpleId], importDate, fileName, [ownerId+coverStatus], lastReadDate, [ownerId+folderId]',
      imageSizes: '[ownerId+simpleId+url], [ownerId+simpleId]',
      covers: '[ownerId+simpleId]',
      folders: '[ownerId+id], [ownerId+parentId]',
      fulltextTranslations:
        '[ownerId+cacheKey], [ownerId+simpleId+docUrl], [ownerId+simpleId+to], [ownerId+simpleId+type], [ownerId+simpleId+contentType]',
      readingprogress: '[ownerId+simpleId]',
    })
    this.version(2).stores({
      [TableNames.DeletedItemsTableName]: '[ownerId+tableName+key], [ownerId+tableName], deletedAt',
    })
    this.version(3).stores({
      lookups: '[ownerId+markId], [ownerId+simpleId]',
    })
    this.version(4).stores({
      [TableNames.ExternalOpenOffersTableName]: '[ownerId+simpleId]',
    })
    this.version(5).stores({
      signKeys: 'id',
    })
    // Drop the CryptoKey store without reading it. WebKit unwraps a stored
    // non-extractable key through the login keychain and prompts the user.
    this.version(6).stores({
      signKeys: null,
      deviceSignKeys: 'id',
    })
    this.version(7).stores({
      [TableNames.ReadingContextsTableName]: '[ownerId+simpleId]',
      [TableNames.BookGlossaryTableName]: '[ownerId+simpleId+to], [ownerId+simpleId]',
    })
    this.version(8).stores({
      [TableNames.MemberFeatureTrialsTableName]: 'featureName',
    })
  }
}
