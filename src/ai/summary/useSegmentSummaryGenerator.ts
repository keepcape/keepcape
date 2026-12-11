import { OpenOptions, type IEventEmitter, type ILocale } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { ICrypto } from '@foxycape/core/kernal/crypto/ICrypto'
import { getExtension } from '@foxycape/core/kernal/common/path'
import type { IAccount, IAiQuota } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import { getHostContext, hasHostContext } from '@/hostContext'
import type { IStorage } from '@/storage/IStorage'
import { ensureFilePermission, isFileSystemFileHandle } from '@/fileVisitor'
import { hasOfficialCloudFile } from '@/bookshelf/syncStatus'
import type { Resource } from '@/bookshelf/types'
import { createOpenOptions, openFileMetaFrom } from '@/reader/openSource'
import { createHeadlessFileLoader } from '@/reader/createHeadlessFileLoader'
import { registerFormatCapabilities } from '@/mediaTypes/registerFormatCapabilities'
import { getTextBuilder } from '@/services/texts/getTextBuilder'
import { useLlmClient, useModelProvider } from '@/ai/llm'
import type { ResourceTabPayload } from '@/tabs/types'
import { tabBookIds } from '../bookIdentity'
import { findOpenedReader } from '../chat/gotoCitation'
import { CustomError } from '@/lib/error'
import { loadAiReplyLanguage } from '../chat/aiPrefs'
import type { ISegmentSummaryGenerator } from './ISegmentSummaryGenerator'
import type { FileParserSession } from './types'

let cached: Promise<ISegmentSummaryGenerator> | undefined

export type SegmentSummaryGeneratorContextDeps = {
  apiClient: IApiClient
  account: IAccount
  aiQuota: IAiQuota
  storage: IStorage
  crypto: ICrypto
  events: Pick<IEventEmitter, 'emit'>
  locale: ILocale
  httpClient: IHttpClient
}

const extensionFromName = (fileName?: string) => {
  const name = fileName?.trim()
  if (!name) {
    return undefined
  }
  return getExtension(name, true) || undefined
}

/**
 * Cloud and OPDS handles are API urls. Their path rarely ends with .epub,
 * so the shelf suffix has to travel with the open options.
 */
export const summaryFileMeta = (
  resource?: Pick<Resource, 'fileName' | 'extension' | 'size'> | null,
  tab?: ResourceTabPayload | null,
): Pick<OpenOptions, 'fileName' | 'extension' | 'fileSize'> => {
  const resourceSize = resource?.size
  const fileSize =
    typeof resourceSize === 'number' && Number.isFinite(resourceSize) && resourceSize > 0
      ? resourceSize
      : tab?.fileSize
  return openFileMetaFrom({
    fileName: resource?.fileName?.trim() || tab?.fileName?.trim(),
    extension:
      resource?.extension?.trim() ||
      extensionFromName(resource?.fileName) ||
      tab?.extension?.trim() ||
      extensionFromName(tab?.fileName),
    fileSize,
  })
}

type WorkspaceTabSource = {
  url: unknown
  payload?: ResourceTabPayload
}

const findWorkspaceTabSource = async (
  simpleId: string,
): Promise<WorkspaceTabSource | undefined> => {
  try {
    const { useWorkspaceStore } = await import('@/stores')
    const workspace = useWorkspaceStore()
    for (const tab of Object.values(workspace.tabs)) {
      if (tab?.url == null) {
        continue
      }
      if (tabBookIds(tab).includes(simpleId)) {
        return { url: tab.url, payload: tab.payload }
      }
    }
  } catch {
    // Pinia may be unavailable outside the UI (tests, workers).
  }
  return undefined
}

const findStoredResource = async (simpleId: string): Promise<Resource | undefined> => {
  if (!simpleId || !hasHostContext()) {
    return undefined
  }
  const { storage, owner } = getHostContext()
  const ownerId = await owner.getOwnerId()
  return storage.resource.getBySimpleId(ownerId, simpleId)
}

const resolveStoredSource = async (simpleId: string): Promise<unknown> => {
  const resource = await findStoredResource(simpleId)
  if (resource?.handle == null) {
    return undefined
  }
  if (isFileSystemFileHandle(resource.handle)) {
    const allowed = await ensureFilePermission(resource.handle)
    if (!allowed) {
      throw new CustomError('Unable to access the file', 'file-permission-denied')
    }
  }
  return resource.handle
}

const resolveResourceSource = async (
  simpleId: string,
): Promise<{ source: unknown; payload?: ResourceTabPayload }> => {
  const tabSource = await findWorkspaceTabSource(simpleId)
  if (tabSource != null) {
    return { source: tabSource.url, payload: tabSource.payload }
  }
  return { source: await resolveStoredSource(simpleId) }
}

export const resolveSummaryFileParser = async (simpleId: string): Promise<FileParserSession> => {
  const openReader = findOpenedReader(simpleId)
  const stored = await findStoredResource(simpleId)
  const openParser = openReader?.getFileParser()
  if (openParser) {
    return { fileParser: openParser, simpleId }
  }

  const located = await resolveResourceSource(simpleId)
  if (located.source == null && !hasOfficialCloudFile(stored ?? {})) {
    throw new CustomError('Not found file', 'file-not-found')
  }

  const loader = await createHeadlessFileLoader()
  try {
    const openOptions = Object.assign(
      new OpenOptions(),
      createOpenOptions(located.source, {
        ...(stored?.simpleId ? { id: stored.simpleId } : {}),
        ...summaryFileMeta(stored, located.payload),
      }),
    )
    await registerFormatCapabilities(loader, openOptions.extension, getHostContext())
    await loader.load(located.source, openOptions)
  } catch (error) {
    await loader.dispose()
    throw error
  }
  const fileParser = loader.getFileParser()
  if (!fileParser) {
    await loader.dispose()
    throw new CustomError('Not found file', 'file-not-found')
  }
  return {
    fileParser,
    simpleId,
    release: () => loader.dispose(),
  }
}

export const useSegmentSummaryGenerator = (
  deps: SegmentSummaryGeneratorContextDeps,
): Promise<ISegmentSummaryGenerator> => {
  if (!cached) {
    cached = (async () => {
      const { SegmentSummaryGenerator } = await import('./SegmentSummaryGenerator')
      return new SegmentSummaryGenerator({
        client: useLlmClient(
          {
            apiClient: deps.apiClient,
            account: deps.account,
            aiQuota: deps.aiQuota,
            kv: deps.storage.kv,
            locale: deps.locale,
          },
          deps.events,
        ),
        modelProvider: useModelProvider(
          { kv: deps.storage.kv, account: deps.account, locale: deps.locale },
          deps.events,
        ),
        storage: deps.storage.segmentSummary,
        account: deps.account,
        crypto: deps.crypto,
        getTextBuilder,
        resolveFileParser: resolveSummaryFileParser,
        getResponseLanguage: () =>
          loadAiReplyLanguage({
            httpClient: deps.httpClient,
            storage: deps.storage,
            locale: deps.locale,
          }),
        events: deps.events,
      })
    })()
  }
  return cached
}

export const resetSegmentSummaryGenerator = () => {
  cached = undefined
}
