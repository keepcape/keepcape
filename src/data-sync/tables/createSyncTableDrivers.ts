import type { Resource } from '@/resource'
import type { IStorage } from '@/storage/IStorage'
import { TableNames } from '@/storage/TableNames'
import type { StoredMark } from '@/storage/IMarkStorage'
import type { StoredTranslateMark } from '@/storage/ITranslateStorage'
import type { StoredExplainMark } from '@/storage/IExplainStorage'
import type { StoredLookupMark } from '@/storage/ILookupStorage'
import type { StoredFulltextTranslation } from '@/storage/IFulltextTranslationStorage'
import type { StoredLlmChat, StoredLlmLastChat, StoredLlmMessage } from '@/storage/ILlmChatStorage'
import type { StoredSegmentSummary } from '@/storage/ISegmentSummaryStorage'
import type { BookshelfFolder } from '@/storage/Folder'
import type { ResourceSettings } from '@/storage/resourceSettings'
import type { StoredReadingProgress } from '@/storage/IReadingProgressStore'
import type { StoredReadingBackground } from '@/storage/IReadingBackgroundStorage'
import type { StoredBookGlossary } from '@/storage/IBookGlossaryStorage'
import { glossaryStorageKey, parseGlossarySyncKey } from '@/storage/glossarySyncKey'
import { resourceLocalKey, resourceSyncKey } from '@/cloud/resourceSyncKey'
import { parseSegmentSummarySyncKey, segmentSummarySyncKey } from '@/cloud/segmentSummarySyncKey'
import { needsOfficialFileUpload, type CloudAssistant } from '@/cloud/CloudAssistant'
import type { BookSyncResolver } from '@/cloud/BookSyncResolver'
import type { BookSyncScope } from '@/cloud/bookSyncScope'
import type { ISyncTableDriver } from '../ISyncTableDriver'
import { officialChannelId } from '../channelSyncMeta'
import {
  asIssueDateText,
  cloneRecord,
  isPlainObject,
  stripLocalSyncFields,
  toMap,
} from './syncTableHelpers'

export type SyncTableDriverDeps = {
  storage: IStorage
  bookResolver: BookSyncResolver
  getScope: () => BookSyncScope
  cloudAssistant?: CloudAssistant
}

const allowRelatedRow = (
  deps: SyncTableDriverDeps,
  tableName: string,
  value: unknown,
  key: string,
  simpleIdOf: ISyncTableDriver['simpleIdOf'],
) => {
  if (tableName === TableNames.FolderTableName) {
    return true
  }
  if (tableName === TableNames.LlmChatsTableName && isPlainObject(value)) {
    const simpleIds = (value.scope as { simpleIds?: string[] } | undefined)?.simpleIds ?? []
    if (simpleIds.length === 0) {
      return true
    }
    return simpleIds.some((id) => deps.bookResolver.isIdIncluded(id, deps.getScope()))
  }
  if (tableName === TableNames.LlmMessagesTableName) {
    const simpleId = simpleIdOf(key, value)
    if (!simpleId) {
      return true
    }
    return deps.bookResolver.isIdIncluded(simpleId, deps.getScope())
  }
  const simpleId = simpleIdOf(key, value)
  if (!simpleId) {
    return false
  }
  return deps.bookResolver.isIdIncluded(simpleId, deps.getScope())
}

const defaultSimpleIdOf = (key: string, value: unknown) => {
  if (isPlainObject(value) && typeof value.simpleId === 'string' && value.simpleId.trim()) {
    return value.simpleId.trim()
  }
  return key
}

const createDriver = (
  deps: SyncTableDriverDeps,
  driver: Omit<ISyncTableDriver, 'toPayload' | 'fromPayload' | 'simpleIdOf' | 'autoSyncOnChange'> &
    Partial<Pick<ISyncTableDriver, 'toPayload' | 'fromPayload' | 'simpleIdOf' | 'autoSyncOnChange'>>,
): ISyncTableDriver => {
  const simpleIdOf = driver.simpleIdOf ?? defaultSimpleIdOf
  return {
    autoSyncOnChange: driver.autoSyncOnChange ?? true,
    simpleIdOf,
    toPayload: async (key, value, _channelId) => {
      if (!allowRelatedRow(deps, driver.name, value, key, simpleIdOf)) {
        return null
      }
      return stripLocalSyncFields(cloneRecord(value))
    },
    fromPayload: async (key, payload) => {
      if (!payload) {
        return undefined
      }
      return { key, value: payload }
    },
    ...driver,
  }
}

const kvDriver = (deps: SyncTableDriverDeps, name: string, simpleIdOf?: ISyncTableDriver['simpleIdOf']) =>
  createDriver(deps, {
    name,
    simpleIdOf,
    list: async () => deps.storage.kv.getAll(name),
    get: async (_ownerId, key) => deps.storage.kv.get(name, key),
    set: async (_ownerId, key, value, from) => {
      await deps.storage.kv.set(name, key, value, from)
    },
    delete: async (_ownerId, key, from) => {
      await deps.storage.kv.delete(name, key, from)
    },
  })

const resourcePayload = async (deps: SyncTableDriverDeps, value: unknown, channelId?: string) => {
  if (!isPlainObject(value)) {
    return null
  }
  let resource = value as Resource
  const revokedId = resource.revokedRemoteResourceId?.trim()
  const included = deps.bookResolver.isIncluded(resource, deps.getScope())
  if (!included && !revokedId) {
    return null
  }
  const officialChannel = !channelId || channelId === officialChannelId
  if (included) {
    if (officialChannel && deps.cloudAssistant) {
      resource = await deps.cloudAssistant.synchronizeResource(resource)
      if (!resourceSyncKey(resource)) {
        return null
      }
      if (needsOfficialFileUpload(resource)) {
        resource = await deps.cloudAssistant.uploadOfficialFile(resource)
      }
    }
    if (officialChannel && !resource.remoteResourceId?.trim() && !resource.customFileId?.trim()) {
      return null
    }
    if (!officialChannel && !resourceSyncKey(resource)) {
      return null
    }
  } else if (!resourceSyncKey(resource)) {
    return null
  }
  const serverData = stripLocalSyncFields(cloneRecord(resource)) as Resource & {
    handle?: unknown
    opfs?: boolean
    sourceUrl?: string
  }
  delete serverData.id
  delete serverData.revokedRemoteResourceId
  delete serverData.sourceUrl
  if (!included) {
    delete serverData.remoteResourceId
    serverData.handle = null
    delete serverData.opfs
    return serverData
  }
  if (resource.customFileId && typeof resource.handle === 'string') {
    serverData.handle = resource.handle
  } else {
    serverData.handle = null
  }
  delete serverData.opfs
  return serverData
}

const resourceFromPayload = async (deps: SyncTableDriverDeps, key: string, payload: unknown) => {
  if (!isPlainObject(payload)) {
    return undefined
  }
  const resource = { ...(payload as Resource) }
  delete resource.id
  const issueDate = asIssueDateText(resource.issueDate)
  if (issueDate) {
    resource.issueDate = issueDate
  }
  const aiIssueDate = asIssueDateText(resource.aiMetadata?.issueDate)
  if (resource.aiMetadata && aiIssueDate) {
    resource.aiMetadata = { ...resource.aiMetadata, issueDate: aiIssueDate }
  }
  const simpleId = resource.simpleId?.trim() ?? ''
  if (!simpleId) {
    return undefined
  }
  const existing = deps.bookResolver.findSyncedResource(simpleId)
  if (existing) {
    resource.handle = existing.handle
    resource.simpleId = existing.simpleId
    resource.id = existing.id
    resource.opfs = existing.opfs
    if (existing.sourceUrl) {
      resource.sourceUrl = existing.sourceUrl
    } else {
      delete resource.sourceUrl
    }
    if (!resource.remoteResourceId?.trim() && existing.remoteResourceId?.trim()) {
      resource.remoteResourceId = existing.remoteResourceId
    }
  }
  return {
    key: existing?.simpleId?.trim() || simpleId || key,
    value: resource,
  }
}

export const createSyncTableDrivers = (deps: SyncTableDriverDeps): ISyncTableDriver[] => {
  const { storage } = deps
  return [
    createDriver(deps, {
      name: TableNames.ReadingProgressTableName,
      autoSyncOnChange: false,
      simpleIdOf: (key) => key,
      list: async (ownerId) =>
        toMap(await storage.readingProgress.listByOwner(ownerId), (item: StoredReadingProgress) => item.simpleId),
      get: async (ownerId, key) => storage.readingProgress.get(ownerId, key),
      set: async (ownerId, key, value, from) => {
        await storage.readingProgress.save(ownerId, key, value as StoredReadingProgress, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.readingProgress.delete(ownerId, key, from)
      },
    }),
    kvDriver(deps, TableNames.TranslateHintsTableName, (key) => key.split(':')[0]),
    kvDriver(deps, TableNames.ResourceQuestionsTableName, (key) => key),
    createDriver(deps, {
      name: TableNames.ReadingContextsTableName,
      simpleIdOf: (key) => key,
      list: async (ownerId) =>
        toMap(
          await storage.readingBackground.listByOwner(ownerId),
          (item: StoredReadingBackground) => item.simpleId,
        ),
      get: async (ownerId, key) => storage.readingBackground.get(ownerId, key),
      set: async (ownerId, key, value, from) => {
        const row = value as StoredReadingBackground
        await storage.readingBackground.save(ownerId, { ...row, simpleId: row.simpleId || key }, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.readingBackground.delete(ownerId, key, from)
      },
    }),
    createDriver(deps, {
      name: TableNames.BookGlossaryTableName,
      simpleIdOf: (key) => key.split(':')[0],
      list: async (ownerId) =>
        toMap(
          await storage.bookGlossary.listByOwner(ownerId),
          (item: StoredBookGlossary) => glossaryStorageKey(item.simpleId, item.to),
        ),
      get: async (ownerId, key) => {
        const parsed = parseGlossarySyncKey(key)
        if (!parsed) {
          return undefined
        }
        return storage.bookGlossary.get(ownerId, parsed.simpleId, parsed.to)
      },
      set: async (ownerId, key, value, from) => {
        const parsed = parseGlossarySyncKey(key)
        const glossary = value as StoredBookGlossary
        const simpleId = glossary.simpleId || parsed?.simpleId || ''
        const to = glossary.to || parsed?.to || ''
        if (!simpleId || !to) {
          return
        }
        await storage.bookGlossary.save(ownerId, { ...glossary, simpleId, to }, from)
      },
      delete: async (ownerId, key, from) => {
        const parsed = parseGlossarySyncKey(key)
        if (!parsed) {
          return
        }
        await storage.bookGlossary.delete(ownerId, parsed.simpleId, parsed.to, from)
      },
    }),
    createDriver(deps, {
      name: TableNames.ResourceSettingsTableName,
      simpleIdOf: (key, value) => {
        if (!isPlainObject(value)) {
          return undefined
        }
        const simpleId = String(value.simpleId ?? '')
        return key === simpleId ? simpleId : undefined
      },
      list: async () => {
        const all = await storage.kv.getAll<ResourceSettings>(TableNames.ResourceSettingsTableName)
        const map = new Map<string, unknown>()
        for (const [key, value] of all) {
          if (value?.simpleId && key === value.simpleId) {
            map.set(key, value)
          }
        }
        return map
      },
      get: async (_ownerId, key) => storage.kv.get(TableNames.ResourceSettingsTableName, key),
      set: async (_ownerId, key, value, from) => {
        await storage.kv.set(TableNames.ResourceSettingsTableName, key, value, from)
      },
      delete: async (_ownerId, key, from) => {
        await storage.kv.delete(TableNames.ResourceSettingsTableName, key, from)
      },
    }),
    createDriver(deps, {
      name: TableNames.LlmLastChatsTableName,
      list: async (ownerId) =>
        toMap(await storage.llmChat.listLastChats(ownerId), (item: StoredLlmLastChat) => item.simpleId),
      get: async (ownerId, key) => {
        const rows = await storage.llmChat.listLastChats(ownerId)
        return rows.find((item) => item.simpleId === key)
      },
      set: async (ownerId, _key, value, from) => {
        await storage.llmChat.putLastChat(ownerId, value as StoredLlmLastChat, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.llmChat.deleteLastChat(ownerId, key, from)
      },
    }),
    createDriver(deps, {
      name: TableNames.MarksTableName,
      list: async (ownerId) => toMap(await storage.mark.listByOwner(ownerId), (item: StoredMark) => item.markId),
      get: async (ownerId, key) => storage.mark.get(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.mark.put(ownerId, value as StoredMark, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.mark.delete(ownerId, key, from)
      },
    }),
    createDriver(deps, {
      name: TableNames.TranslatesTableName,
      list: async (ownerId) =>
        toMap(await storage.translate.listByOwner(ownerId), (item: StoredTranslateMark) => item.markId),
      get: async (ownerId, key) => storage.translate.get(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.translate.put(ownerId, value as StoredTranslateMark, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.translate.delete(ownerId, key, from)
      },
    }),
    createDriver(deps, {
      name: TableNames.ExplainsTableName,
      list: async (ownerId) =>
        toMap(await storage.explain.listByOwner(ownerId), (item: StoredExplainMark) => item.markId),
      get: async (ownerId, key) => storage.explain.get(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.explain.put(ownerId, value as StoredExplainMark, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.explain.delete(ownerId, key, from)
      },
    }),
    createDriver(deps, {
      name: TableNames.LookupsTableName,
      list: async (ownerId) =>
        toMap(await storage.lookup.listByOwner(ownerId), (item: StoredLookupMark) => item.markId),
      get: async (ownerId, key) => storage.lookup.get(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.lookup.put(ownerId, value as StoredLookupMark, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.lookup.delete(ownerId, key, from)
      },
    }),
    createDriver(deps, {
      name: TableNames.FulltextTranslationsTableName,
      list: async (ownerId) =>
        toMap(
          await storage.fulltextTranslation.listByOwner(ownerId),
          (item: StoredFulltextTranslation) => item.cacheKey,
        ),
      get: async (ownerId, key) => storage.fulltextTranslation.get(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.fulltextTranslation.put(ownerId, value as StoredFulltextTranslation, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.fulltextTranslation.delete(ownerId, key, from)
      },
    }),
    createDriver(deps, {
      name: TableNames.LlmChatsTableName,
      list: async (ownerId) => toMap(await storage.llmChat.listByOwner(ownerId), (item: StoredLlmChat) => item.id),
      get: async (ownerId, key) => storage.llmChat.getChat(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.llmChat.putChat(ownerId, value as StoredLlmChat, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.llmChat.deleteChat(ownerId, key, from)
      },
    }),
    createDriver(deps, {
      name: TableNames.LlmMessagesTableName,
      list: async (ownerId) =>
        toMap(await storage.llmChat.listMessagesByOwner(ownerId), (item: StoredLlmMessage) => item.id),
      get: async (ownerId, key) => storage.llmChat.getMessage(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.llmChat.putMessage(ownerId, value as StoredLlmMessage, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.llmChat.deleteMessages(ownerId, [key], from)
      },
    }),
    createDriver(deps, {
      name: TableNames.SegmentSummariesTableName,
      simpleIdOf: (key, value) => {
        if (isPlainObject(value) && typeof value.simpleId === 'string') {
          return value.simpleId
        }
        return parseSegmentSummarySyncKey(key)?.simpleId
      },
      list: async (ownerId) =>
        toMap(await storage.segmentSummary.listByOwner(ownerId), (item: StoredSegmentSummary) =>
          segmentSummarySyncKey(item.simpleId, item.segmentId),
        ),
      get: async (ownerId, key) => {
        const parsed = parseSegmentSummarySyncKey(key)
        if (!parsed) {
          return undefined
        }
        return storage.segmentSummary.get(ownerId, parsed.simpleId, parsed.segmentId)
      },
      set: async (ownerId, _key, value, from) => {
        await storage.segmentSummary.put(ownerId, value as StoredSegmentSummary, from)
      },
      delete: async (ownerId, key, from) => {
        const parsed = parseSegmentSummarySyncKey(key)
        if (!parsed) {
          return
        }
        await storage.segmentSummary.delete(ownerId, parsed.simpleId, parsed.segmentId, from)
      },
    }),
    createDriver(deps, {
      name: TableNames.ResourceTableName,
      simpleIdOf: (_key, value) => (isPlainObject(value) ? String(value.simpleId ?? '') : ''),
      list: async (ownerId) =>
        toMap(await storage.resource.list(ownerId), (item: Resource) => resourceLocalKey(item) ?? ''),
      get: async (ownerId, key) => {
        const syncKey = key.trim()
        if (!syncKey) {
          return undefined
        }
        return storage.resource.getBySimpleId(ownerId, syncKey)
      },
      set: async (ownerId, _key, value, from) => {
        const resource = value as Resource
        const simpleId = resource.simpleId?.trim() ?? ''
        const existing = simpleId ? await storage.resource.getBySimpleId(ownerId, simpleId) : undefined
        if (existing) {
          await storage.resource.update(
            ownerId,
            { ...existing, ...resource, id: existing.id, simpleId: existing.simpleId },
            from,
          )
          return
        }
        if (!simpleId) {
          return
        }
        const incoming = { ...resource }
        delete incoming.id
        await storage.resource.add(ownerId, incoming, from)
      },
      delete: async (ownerId, key, from) => {
        const existing = await storage.resource.getBySimpleId(ownerId, key.trim())
        if (existing?.id != null) {
          await storage.resource.delete(ownerId, existing.id, from)
        }
      },
      toPayload: async (_key, value, channelId) => resourcePayload(deps, value, channelId),
      fromPayload: async (key, payload) => resourceFromPayload(deps, key, payload),
      preparePush: async (channelId, _key, value) => {
        if (channelId !== officialChannelId) {
          return value
        }
        return value
      },
    }),
    createDriver(deps, {
      name: TableNames.FolderTableName,
      simpleIdOf: () => undefined,
      list: async (ownerId) => toMap(await storage.folder.list(ownerId), (item: BookshelfFolder) => item.id),
      get: async (ownerId, key) => storage.folder.get(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        const folder = value as BookshelfFolder
        const existing = folder.id ? await storage.folder.get(ownerId, folder.id) : undefined
        if (existing) {
          await storage.folder.update(ownerId, { ...existing, ...folder }, from)
          return
        }
        await storage.folder.add(ownerId, folder)
      },
      delete: async (ownerId, key, from) => {
        await storage.folder.delete(ownerId, key, from)
      },
    }),
  ]
}
