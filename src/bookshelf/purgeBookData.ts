import type { StoredLlmChat } from '@/storage/ILlmChatStorage'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { IReadingProgressStore } from '@/storage/IReadingProgressStore'
import type { IFulltextTranslationStorage } from '@/storage/IFulltextTranslationStorage'
import type { IExplainStorage } from '@/storage/IExplainStorage'
import type { ILookupStorage } from '@/storage/ILookupStorage'
import type { ILlmChatStorage } from '@/storage/ILlmChatStorage'
import type { IMarkStorage } from '@/storage/IMarkStorage'
import type { IBookGlossaryStorage } from '@/storage/IBookGlossaryStorage'
import type { IReadingBackgroundStorage } from '@/storage/IReadingBackgroundStorage'
import type { ISegmentSummaryStorage } from '@/storage/ISegmentSummaryStorage'
import type { ITranslateStorage } from '@/storage/ITranslateStorage'
import { ownerIdsForQuery } from '@/storage/ownerQuery'
import { TableNames } from '@/stores/TableNames'
import { FULLTEXT_TRANSLATE_DIR } from '@/fulltext-translate/cache'
import { sanitizeFileName } from '@/fileVisitor'
import { FAVORITE_MARK_TYPE } from '@/image/collectedImage'
import { deleteResourceSettings } from '@/storage/resourceSettings'

const READING_SESSION_TABLE = 'readingsession'
const RESUME_HOOK_TABLE = 'resumehook'

export type PurgeBookIdentity = {
  simpleId?: string
}

export type PurgeBookStorage = {
  mark: IMarkStorage
  translate: ITranslateStorage
  explain: IExplainStorage
  lookup: ILookupStorage
  fulltextTranslation: IFulltextTranslationStorage
  segmentSummary: ISegmentSummaryStorage
  llmChat: ILlmChatStorage
  readingProgress: IReadingProgressStore
  readingBackground: IReadingBackgroundStorage
  bookGlossary: IBookGlossaryStorage
  kv: IKVStorage
}

export type PurgeBookDataDeps = {
  ownerId: string
  storage: PurgeBookStorage
  deleteCollectedImage?: (filePath?: string) => Promise<void>
  deleteFile?: (path: string) => Promise<void>
}

const simpleIdOf = (resource: PurgeBookIdentity) => resource.simpleId?.trim() ?? ''

const ignore = async (task: () => Promise<void>) => {
  try {
    await task()
  } catch {
    // Related-data cleanup must not block removing the book.
  }
}

const toFulltextPath = (name: string) => `${FULLTEXT_TRANSLATE_DIR}/${sanitizeFileName(name)}`

const deleteForOwners = async (
  owners: string[],
  remove: (ownerId: string) => Promise<void>,
) => {
  for (const ownerId of owners) {
    await ignore(() => remove(ownerId))
  }
}

const deletePrefixedKeys = async (kv: IKVStorage, tableName: string, simpleId: string) => {
  const rows = await kv.getAll(tableName)
  const prefix = `${simpleId}:`
  for (const key of rows.keys()) {
    if (key.startsWith(prefix)) {
      await ignore(() => kv.delete(tableName, key))
    }
  }
}

type MarkRow = {
  markId?: string
  type?: string
  filePath?: string
}

const purgeMarkRows = async (
  rows: MarkRow[],
  owners: string[],
  remove: (ownerId: string, markId: string) => Promise<void>,
  beforeDelete?: (row: MarkRow) => Promise<void>,
) => {
  for (const row of rows) {
    const markId = row.markId
    if (!markId) {
      continue
    }
    if (beforeDelete) {
      await beforeDelete(row)
    }
    await deleteForOwners(owners, (ownerId) => remove(ownerId, markId))
  }
}

const purgeMarks = async (
  storage: PurgeBookStorage,
  ownerId: string,
  owners: string[],
  simpleId: string,
  deleteCollectedImage?: (filePath?: string) => Promise<void>,
) => {
  const marks = await storage.mark.listByResource(ownerId, simpleId)
  await purgeMarkRows(
    marks,
    owners,
    (owner, markId) => storage.mark.delete(owner, markId),
    async (mark) => {
      if (mark.type === FAVORITE_MARK_TYPE && mark.filePath && deleteCollectedImage) {
        await ignore(() => deleteCollectedImage(mark.filePath))
      }
    },
  )
}

const purgeTranslates = async (
  storage: PurgeBookStorage,
  ownerId: string,
  owners: string[],
  simpleId: string,
) => {
  const marks = await storage.translate.listByResource(ownerId, simpleId)
  await purgeMarkRows(marks, owners, (owner, markId) => storage.translate.delete(owner, markId))
}

const purgeLookups = async (
  storage: PurgeBookStorage,
  ownerId: string,
  owners: string[],
  simpleId: string,
) => {
  const marks = await storage.lookup.listByResource(ownerId, simpleId)
  await purgeMarkRows(marks, owners, (owner, markId) => storage.lookup.delete(owner, markId))
}

const purgeExplains = async (
  storage: PurgeBookStorage,
  ownerId: string,
  owners: string[],
  simpleId: string,
) => {
  const marks = await storage.explain.listByResource(ownerId, simpleId)
  await purgeMarkRows(marks, owners, (owner, markId) => storage.explain.delete(owner, markId))
}

const purgeSummaries = async (
  storage: PurgeBookStorage,
  ownerId: string,
  owners: string[],
  simpleId: string,
) => {
  const rows = await storage.segmentSummary.listByResource(ownerId, simpleId)
  for (const row of rows) {
    const segmentId = row.segmentId || row.id
    if (!segmentId) {
      continue
    }
    await deleteForOwners(owners, (owner) =>
      storage.segmentSummary.delete(owner, simpleId, segmentId),
    )
  }
}

const purgeFulltext = async (
  storage: IFulltextTranslationStorage,
  ownerId: string,
  owners: string[],
  simpleId: string,
  deleteFile?: (path: string) => Promise<void>,
) => {
  const rows = await storage.listByResource(ownerId, simpleId)
  for (const row of rows) {
    const cacheKey = row.cacheKey?.trim()
    if (!cacheKey) {
      continue
    }
    await deleteForOwners(owners, (owner) => storage.delete(owner, cacheKey))
    if (!deleteFile) {
      continue
    }
    await ignore(() => deleteFile(toFulltextPath(`${cacheKey}.json`)))
    await ignore(() => deleteFile(toFulltextPath(`toc-${cacheKey}.json`)))
  }
}

const purgeChats = async (
  storage: PurgeBookStorage,
  ownerId: string,
  owners: string[],
  simpleId: string,
) => {
  const chats = await storage.llmChat.listByResource(ownerId, simpleId)
  for (const chat of chats) {
    if (!chat.id) {
      continue
    }
    const scopeIds = chat.scope?.simpleIds?.filter(Boolean) ?? []
    const remaining = scopeIds.filter((id) => id !== simpleId)
    if (remaining.length === 0) {
      const messages = await storage.llmChat.listMessages(ownerId, chat.id)
      const messageIds = messages.map((message) => message.id).filter(Boolean)
      await deleteForOwners(owners, async (owner) => {
        if (messageIds.length > 0) {
          await storage.llmChat.deleteMessages(owner, messageIds)
        }
        await storage.llmChat.deleteChat(owner, chat.id)
      })
      continue
    }
    await ignore(() =>
      storage.llmChat.putChat(ownerId, {
        ...chat,
        scope: { simpleIds: remaining },
      }),
    )
  }
  await deleteForOwners(owners, (owner) => storage.llmChat.deleteLastChat(owner, simpleId))
}

/** Remove marks, progress, translations, and other rows that belong to one book. */
export const purgeBookData = async (resource: PurgeBookIdentity, deps: PurgeBookDataDeps) => {
  const simpleId = simpleIdOf(resource)
  if (!simpleId) {
    return
  }
  const owners = ownerIdsForQuery(deps.ownerId)
  const { storage } = deps
  await ignore(() => purgeMarks(storage, deps.ownerId, owners, simpleId, deps.deleteCollectedImage))
  await ignore(() => purgeTranslates(storage, deps.ownerId, owners, simpleId))
  await ignore(() => purgeExplains(storage, deps.ownerId, owners, simpleId))
  await ignore(() => purgeLookups(storage, deps.ownerId, owners, simpleId))
  await ignore(() => purgeSummaries(storage, deps.ownerId, owners, simpleId))
  await deleteForOwners(owners, (owner) => storage.readingProgress.delete(owner, simpleId))
  await deleteForOwners(owners, (owner) => storage.readingBackground.delete(owner, simpleId))
  await deleteForOwners(owners, (owner) => storage.bookGlossary.deleteByResource(owner, simpleId))
  await ignore(() => storage.kv.delete(READING_SESSION_TABLE, simpleId))
  await ignore(() => storage.kv.delete(RESUME_HOOK_TABLE, simpleId))
  await ignore(() => storage.kv.delete(TableNames.ResourceQuestionsTableName, simpleId))
  await ignore(() => deletePrefixedKeys(storage.kv, TableNames.TranslateHintsTableName, simpleId))
  await ignore(() =>
    purgeFulltext(storage.fulltextTranslation, deps.ownerId, owners, simpleId, deps.deleteFile),
  )
  await ignore(() => purgeChats(storage, deps.ownerId, owners, simpleId))
  await ignore(() => deleteResourceSettings(storage.kv, { simpleId }))
}
