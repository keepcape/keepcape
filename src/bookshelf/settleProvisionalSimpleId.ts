import { MemoryByteSource } from '@foxycape/core/kernal/io/MemoryByteSource'
import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { IByteSource } from '@foxycape/core/kernal/io/IByteSource'
import type { IFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { simpleIdFromByteSource } from '@/fileVisitor/simpleIdSample'
import { computeMd5 } from '@/crypto/MD5'
import { displayCoverSrc } from '@/resource'
import {
  deleteResourceSettings,
  patchResourceSettings,
  readResourceSettings,
} from '@/storage/resourceSettings'
import type { IStorage } from '@/storage/IStorage'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import type { Resource, ResourceCover } from './types'

export type SampleShelfSimpleIdPorts = {
  fileUrlParser: IFileUrlParser
  globalWorker?: Pick<IGlobalWorker, 'computeMd5'>
}

const md5OfBlob = async (blob: Blob, worker?: Pick<IGlobalWorker, 'computeMd5'>) => {
  if (worker) {
    return worker.computeMd5(blob)
  }
  return computeMd5(blob)
}

const openShelfByteSource = async (
  resource: Resource,
  fileUrlParser: IFileUrlParser,
): Promise<IByteSource> => {
  const options = Object.assign(new FileUrlParserOptions(), {
    id: resource.simpleId,
    extension: resource.extension,
    fileName: resource.fileName,
    ...(typeof resource.size === 'number' && resource.size > 0 ? { fileSize: resource.size } : {}),
  })
  const parsed = await fileUrlParser.parse(resource.handle, options)
  if (parsed.byteSource) {
    return parsed.byteSource
  }
  if (parsed.data) {
    return new MemoryByteSource(parsed.data)
  }
  throw new Error('Unable to read file bytes')
}

/** Sample the open book's bytes. The caller closes nothing; this source is independent of the reader. */
export const sampleShelfSimpleId = async (resource: Resource, ports: SampleShelfSimpleIdPorts) => {
  const source = await openShelfByteSource(resource, ports.fileUrlParser)
  try {
    const simpleId = await simpleIdFromByteSource(source, (blob) => md5OfBlob(blob, ports.globalWorker))
    return { simpleId, size: source.size }
  } finally {
    await source.close()
  }
}

const moveAllowSync = async (
  storage: IStorage,
  fromId: string,
  toId: string,
  keep: boolean,
) => {
  const settings = await readResourceSettings(storage.kv, { simpleId: fromId })
  const allowSync = settings?.sync?.allowSync
  if (keep && (allowSync === true || allowSync === false)) {
    const destination = await readResourceSettings(storage.kv, { simpleId: toId })
    if (destination?.sync?.allowSync !== true && destination?.sync?.allowSync !== false) {
      await patchResourceSettings(storage.kv, { simpleId: toId }, 'sync', { allowSync })
    }
  }
  await deleteResourceSettings(storage.kv, { simpleId: fromId })
}

const moveMarks = async (storage: IStorage, ownerId: string, fromId: string, toId: string) => {
  const marks = await storage.mark.listByResource(ownerId, fromId)
  for (const mark of marks) {
    const { ownerId: _ownerId, ...rest } = mark as typeof mark & { ownerId?: string }
    await storage.mark.put(ownerId, { ...rest, simpleId: toId })
  }
}

const deleteMarks = async (storage: IStorage, ownerId: string, simpleId: string) => {
  const marks = await storage.mark.listByResource(ownerId, simpleId)
  for (const mark of marks) {
    if (mark.markId) {
      await storage.mark.delete(ownerId, mark.markId)
    }
  }
}

const moveProgress = async (storage: IStorage, ownerId: string, fromId: string, toId: string) => {
  const row = await storage.readingProgress.get(ownerId, fromId)
  if (row) {
    await storage.readingProgress.save(ownerId, toId, row)
  }
  await storage.readingProgress.delete(ownerId, fromId)
}

export const moveProvisionalCover = async (
  storage: IStorage,
  ownerId: string,
  fromId: string,
  toId: string,
  onlyIfMissing: boolean,
): Promise<ResourceCover | undefined> => {
  const incoming = await storage.cover.get(ownerId, fromId)
  const current = toId ? await storage.cover.get(ownerId, toId) : undefined
  if (incoming && toId && (!onlyIfMissing || !displayCoverSrc(current))) {
    await storage.cover.put(ownerId, { ...incoming, simpleId: toId })
  }
  if (incoming) {
    await storage.cover.delete(ownerId, fromId)
  }
  return toId ? storage.cover.get(ownerId, toId) : undefined
}

/** Keep data written under the placeholder by moving it onto the real simpleId. */
export const adoptProvisionalBookData = async (
  storage: IStorage,
  ownerId: string,
  fromId: string,
  toId: string,
) => {
  await moveProgress(storage, ownerId, fromId, toId)
  await moveMarks(storage, ownerId, fromId, toId)
  await moveAllowSync(storage, fromId, toId, true)
  return moveProvisionalCover(storage, ownerId, fromId, toId, false)
}

/** Drop placeholder progress, marks, settings, and cover. Real-id rows stay. */
export const discardProvisionalBookData = async (
  storage: IStorage,
  ownerId: string,
  fromId: string,
  coverTargetId?: string,
) => {
  await storage.readingProgress.delete(ownerId, fromId)
  await deleteMarks(storage, ownerId, fromId)
  await moveAllowSync(storage, fromId, coverTargetId ?? '', false)
  return moveProvisionalCover(storage, ownerId, fromId, coverTargetId ?? '', true)
}
