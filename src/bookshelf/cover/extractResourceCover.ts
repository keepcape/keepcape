import { OpenOptions, type IFileParser, type Reader } from '@foxycape/core/kernal'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { registerFormatCapabilities, type RegisterFormatCapabilitiesPorts } from '@/mediaTypes/registerFormatCapabilities'
import { createOpenOptions } from '@/reader/openSource'
import { createHeadlessFileLoader, type HeadlessFileLoaderPorts } from '@/reader/createHeadlessFileLoader'
import type { IFileVisitor } from '@/fileVisitor'
import type { IOwner } from '@/identity/IOwner'
import type { IStorage } from '@/storage/IStorage'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import {
  applyCoverExtractError,
  bibliographicFromMetadata,
  COVER_IMAGE_SIZE,
  needsCoverExtract,
  needsMetadataExtract,
} from '@/resource'
import { ensureFilePermission, isFileSystemFileHandle } from '@/fileVisitor'
import { resolveBookshelfSource } from '../openBookshelfResource'
import { hasOfficialCloudFile } from '../syncStatus'
import type { Resource, ResourceCover } from '../types'
import { blobToDataUrl } from './blobToDataUrl'
import { finishCoverOnlyCache, noteMissingCoverCache } from './coverOnlyCache'

export { COVER_IMAGE_SIZE } from '@/resource'

export type CoverExtractResult = {
  resource: Resource
  cover?: ResourceCover
}

export type CoverExtractPorts = HeadlessFileLoaderPorts &
  RegisterFormatCapabilitiesPorts & {
    fileVisitor: IFileVisitor
    storage: IStorage
    owner: IOwner
    globalWorker: IGlobalWorker
  }

type FileParserSession = {
  fileParser: IFileParser
  simpleId?: string
  release?: () => Promise<void>
}

const findOpenReader = (simpleId: string | undefined): Reader | undefined => {
  const id = simpleId?.trim()
  if (!id) {
    return undefined
  }
  return ReaderHub.readers.find((reader) => reader.context?.id === id)
}

const resolveOpenParser = (resource: Resource): FileParserSession | undefined => {
  const reader = findOpenReader(resource.simpleId)
  const fileParser = reader?.getFileParser?.()
  if (!fileParser) {
    return undefined
  }
  return {
    fileParser,
    simpleId: reader?.context?.id || resource.simpleId,
  }
}

/** PDF cover rendering issues many small ranges. A local cache matches a normal open. */
const isPdfResource = (extension: string | undefined) => {
  const value = extension?.trim().toLowerCase() ?? ''
  return value === '.pdf' || value === 'pdf'
}

const resolveHeadlessParser = async (
  resource: Resource,
  host: CoverExtractPorts,
): Promise<FileParserSession> => {
  const source = await resolveBookshelfSource(resource, host.fileVisitor)
  if (source == null && !hasOfficialCloudFile(resource)) {
    throw new Error('Missing file handle')
  }
  if (isFileSystemFileHandle(source)) {
    const allowed = await ensureFilePermission(source)
    if (!allowed) {
      throw new Error('Unable to access the file')
    }
  }
  const loader = await createHeadlessFileLoader(host)
  try {
    const openOptions = Object.assign(
      new OpenOptions(),
      createOpenOptions(source, {
        extension: resource.extension,
        fileName: resource.fileName,
        ...(isPdfResource(resource.extension) ? {} : { preferRemoteRange: true }),
        ...resource.simpleId ? { id: resource.simpleId } : {},
      }),
    )
    await registerFormatCapabilities(loader, openOptions.extension, host)
    await loader.load(source, openOptions)
  } catch (error) {
    await loader.dispose()
    throw error
  }
  const fileParser = loader.getFileParser()
  if (!fileParser) {
    await loader.dispose()
    throw new Error('Not found file')
  }
  return {
    fileParser,
    simpleId: loader.context?.id || resource.simpleId,
    release: () => loader.dispose(),
  }
}

const toCoverDataUrl = async (blob: Blob, host: CoverExtractPorts) => {
  try {
    const resized = await host.globalWorker.resizeImage(blob, COVER_IMAGE_SIZE, COVER_IMAGE_SIZE, {
      quality: 0.9,
      mimetype: 'image/jpeg',
      meetMinSide: true,
    })
    if (resized?.size) {
      return blobToDataUrl(resized)
    }
  } catch {
    // keep the original blob when resize is unavailable
  }
  return blobToDataUrl(blob)
}

const persistCoverStatus = async (
  resource: Resource,
  patch: Partial<Resource>,
  host?: CoverExtractPorts,
) => {
  if (!host || resource.id == null) {
    return { ...resource, ...patch }
  }
  const { storage, owner } = host
  const ownerId = await owner.getOwnerId()
  const current = await storage.resource.get(ownerId, resource.id)
  if (!current) {
    return resource
  }
  const next = {
    ...current,
    ...patch,
    id: current.id,
    simpleId: current.simpleId,
  }
  await storage.resource.update(ownerId, next)
  return next
}

const readBibliographicPatch = async (fileParser: IFileParser) => {
  try {
    const metadata = await fileParser.getMetadata()
    return bibliographicFromMetadata(metadata)
  } catch {
    return bibliographicFromMetadata(null)
  }
}

export const extractResourceCover = async (
  resource: Resource,
  options?: { preferOpenReader?: boolean },
  host?: CoverExtractPorts,
): Promise<CoverExtractResult> => {
  const simpleId = resource.simpleId?.trim()
  if (!simpleId) {
    return { resource }
  }
  const shouldExtractCover = needsCoverExtract(resource)
  const shouldExtractMetadata = needsMetadataExtract(resource)
  if (!shouldExtractCover && !shouldExtractMetadata) {
    return { resource }
  }
  const preferOpenReader = options?.preferOpenReader !== false
  let session: FileParserSession | undefined
  let bibliographic: Partial<Resource> = {}
  try {
    session = preferOpenReader ? resolveOpenParser(resource) : undefined
    if (!session) {
      if (!host) {
        return { resource }
      }
      await noteMissingCoverCache(resource, host.fileVisitor)
      session = await resolveHeadlessParser(resource, host)
    }
    const sessionSimpleId = session.simpleId?.trim() || simpleId
    if (shouldExtractMetadata) {
      bibliographic = await readBibliographicPatch(session.fileParser)
    }
    if (!shouldExtractCover) {
      return {
        resource: await persistCoverStatus(resource, bibliographic, host),
      }
    }
    const blob = await session.fileParser.getCover(COVER_IMAGE_SIZE, COVER_IMAGE_SIZE)
    if (!host) {
      return {
        resource: await persistCoverStatus(resource, {
          coverStatus: 'done',
          ...bibliographic,
        }),
      }
    }
    const { storage, owner } = host
    const ownerId = await owner.getOwnerId()
    if (resource.id != null && !(await storage.resource.get(ownerId, resource.id))) {
      return { resource }
    }
    const existing = await storage.cover.get(ownerId, sessionSimpleId)
    let cover = existing
    if (blob && blob.size > 0) {
      const dataUrl = await toCoverDataUrl(blob, host)
      cover = {
        ownerId,
        simpleId: sessionSimpleId,
        cover: dataUrl,
        customCover: existing?.customCover,
      }
      await storage.cover.put(ownerId, cover)
    }
    const next = await persistCoverStatus(resource, {
      coverStatus: 'done',
      ...bibliographic,
    }, host)
    return { resource: next, cover }
  } catch {
    if (!shouldExtractCover) {
      return {
        resource: await persistCoverStatus(resource, {
          author: resource.author ?? '',
        }, host),
      }
    }
    const next = await persistCoverStatus(resource, {
      ...applyCoverExtractError(resource.coverErrorCount),
      ...bibliographic,
    }, host)
    return { resource: next }
  } finally {
    try {
      await session?.release?.()
    } finally {
      await finishCoverOnlyCache(resource, host?.fileVisitor)
    }
  }
}

export const persistOpenedResourceCover = async (
  reader: Reader | null | undefined,
  host?: CoverExtractPorts,
) => {
  if (!reader || !host) {
    return
  }
  const simpleId = reader.context?.id?.trim()
  if (!simpleId) {
    return
  }
  const { storage, owner } = host
  const ownerId = await owner.getOwnerId()
  const resource = await storage.resource.getBySimpleId(ownerId, simpleId)
  if (!resource || (!needsCoverExtract(resource) && !needsMetadataExtract(resource))) {
    return
  }
  const result = await extractResourceCover(resource, { preferOpenReader: true }, host)
  try {
    const { useBookshelfStore } = await import('../useBookshelfStore')
    useBookshelfStore().applyCoverExtractResult(result)
  } catch {
    // Pinia may be unavailable outside the UI
  }
}
