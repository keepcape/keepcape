import { OpenOptions, type IEventEmitter, type ILocale } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { ICrypto } from '@foxycape/core/kernal/crypto/ICrypto'
import { getExtension } from '@foxycape/core/kernal/common/path'
import type { IAccount, IAiQuota } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import type { IStorage } from '@/storage/IStorage'
import { ensureFilePermission, isFileSystemFileHandle } from '@/fileVisitor'
import { hasOfficialCloudFile } from '@/bookshelf/syncStatus'
import type { CoverExtractPorts } from '@/bookshelf/cover/extractResourceCover'
import type { Resource } from '@/resource'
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

export type SegmentSummaryGeneratorContextDeps = CoverExtractPorts & {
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

const findStoredResource = async (
  ports: CoverExtractPorts,
  simpleId: string,
): Promise<Resource | undefined> => {
  if (!simpleId || !ports.storage?.resource || !ports.owner) {
    return undefined
  }
  const ownerId = await ports.owner.getOwnerId()
  return ports.storage.resource.getBySimpleId(ownerId, simpleId)
}

const resolveStoredSource = async (ports: CoverExtractPorts, simpleId: string): Promise<unknown> => {
  const resource = await findStoredResource(ports, simpleId)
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
  ports: CoverExtractPorts,
  simpleId: string,
): Promise<{ source: unknown; payload?: ResourceTabPayload }> => {
  const tabSource = await findWorkspaceTabSource(simpleId)
  if (tabSource != null) {
    return { source: tabSource.url, payload: tabSource.payload }
  }
  return { source: await resolveStoredSource(ports, simpleId) }
}

export const resolveSummaryFileParser = async (
  ports: CoverExtractPorts,
  simpleId: string,
): Promise<FileParserSession> => {
  const openReader = findOpenedReader(simpleId)
  const stored = await findStoredResource(ports, simpleId)
  const openParser = openReader?.getFileParser()
  if (openParser) {
    return { fileParser: openParser, simpleId }
  }

  const located = await resolveResourceSource(ports, simpleId)
  if (located.source == null && !hasOfficialCloudFile(stored ?? {})) {
    throw new CustomError('Not found file', 'file-not-found')
  }

  const loader = await createHeadlessFileLoader(ports)
  try {
    const openOptions = Object.assign(
      new OpenOptions(),
      createOpenOptions(located.source, {
        ...(stored?.simpleId ? { id: stored.simpleId } : {}),
        ...summaryFileMeta(stored, located.payload),
      }),
    )
    await registerFormatCapabilities(loader, openOptions.extension, ports)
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
        resolveFileParser: (simpleId) => resolveSummaryFileParser(deps, simpleId),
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
