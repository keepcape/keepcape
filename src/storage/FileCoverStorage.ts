import type { IFileVisitor } from '@/fileVisitor/IFileVisitor'
import { isCoverPath } from '@/lib/cachePath'
import type { ResourceCover } from '@/resource'
import type { DexieCoverStorage } from './dexie/DexieCoverStorage'
import type { ICoverStorage } from './ICoverStorage'
import { isCoverDataUrl, persistCoverValue, readCoverHash, readCoverValue } from './coverFiles'

/** Persists cover bytes as local files. Callers still read and write data URLs. */
export class FileCoverStorage implements ICoverStorage {
  private fileVisitor: IFileVisitor | undefined
  private fileVisitorLoader: (() => Promise<IFileVisitor>) | undefined

  constructor(private readonly inner: DexieCoverStorage) {}

  bindFileVisitor = (fileVisitor: IFileVisitor) => {
    this.fileVisitor = fileVisitor
  }

  bindFileVisitorLoader = (loader: () => Promise<IFileVisitor>) => {
    this.fileVisitorLoader = loader
  }

  get = async (ownerId: string, simpleId: string): Promise<ResourceCover | undefined> => {
    const record = await this.inner.get(ownerId, simpleId)
    if (!record) {
      return undefined
    }
    const visitor = await this.resolveFileVisitor()
    if (!visitor) {
      return record
    }
    const hydrated = await this.hydrateCoverRecord(visitor, record)
    if (isCoverDataUrl(record.cover) || isCoverDataUrl(record.customCover)) {
      try {
        const stored = await this.persistCoverRecord(visitor, {
          simpleId: record.simpleId,
          ownerId: record.ownerId ?? ownerId,
          cover: record.cover,
          customCover: record.customCover,
        })
        await this.inner.put(record.ownerId ?? ownerId, stored)
      } catch {
        // Keep the hydrated data URL so a failed migrate does not hide the cover.
      }
    }
    return hydrated
  }

  getHash = async (ownerId: string, simpleId: string) => {
    const record = await this.inner.get(ownerId, simpleId)
    if (!record) {
      return undefined
    }
    const visitor = await this.resolveFileVisitor()
    return (await readCoverHash(record.customCover, visitor)) ?? readCoverHash(record.cover, visitor)
  }

  put = async (ownerId: string, record: ResourceCover): Promise<void> => {
    const previous = await this.inner.get(ownerId, record.simpleId)
    const visitor = await this.resolveFileVisitor()
    const stored = visitor
      ? await this.persistCoverRecord(visitor, { ...record, ownerId })
      : record
    await this.inner.put(ownerId, stored)
    if (!visitor) {
      return
    }
    const nextPaths = new Set(this.coverPathsOf(stored))
    await this.deleteUnreferencedCoverFiles(
      visitor,
      this.coverPathsOf(previous).filter((path) => !nextPaths.has(path)),
    )
  }

  delete = async (ownerId: string, simpleId: string): Promise<void> => {
    const previous = await this.inner.get(ownerId, simpleId)
    await this.inner.delete(ownerId, simpleId)
    const visitor = await this.resolveFileVisitor()
    if (!visitor) {
      return
    }
    await this.deleteUnreferencedCoverFiles(visitor, this.coverPathsOf(previous))
  }

  private resolveFileVisitor = async () => {
    if (this.fileVisitor) {
      return this.fileVisitor
    }
    if (!this.fileVisitorLoader) {
      return undefined
    }
    this.fileVisitor = await this.fileVisitorLoader()
    return this.fileVisitor
  }

  private persistCoverRecord = async (visitor: IFileVisitor, record: ResourceCover): Promise<ResourceCover> => ({
    simpleId: record.simpleId,
    ownerId: record.ownerId,
    cover: await persistCoverValue(visitor, record.cover),
    customCover: await persistCoverValue(visitor, record.customCover),
  })

  private hydrateCoverRecord = async (visitor: IFileVisitor, record: ResourceCover): Promise<ResourceCover> => ({
    ...record,
    cover: await readCoverValue(visitor, record.cover),
    customCover: await readCoverValue(visitor, record.customCover),
  })

  private coverPathsOf = (record: ResourceCover | undefined) =>
    [record?.cover, record?.customCover].filter((value): value is string => Boolean(value && isCoverPath(value)))

  private referencedCoverPaths = async () => {
    const paths = new Set<string>()
    for (const row of await this.inner.listAll()) {
      for (const path of this.coverPathsOf(row)) {
        paths.add(path)
      }
    }
    return paths
  }

  private deleteUnreferencedCoverFiles = async (visitor: IFileVisitor, paths: string[]) => {
    if (paths.length === 0) {
      return
    }
    const referenced = await this.referencedCoverPaths()
    for (const path of paths) {
      if (!referenced.has(path)) {
        await visitor.deleteFile(path).catch(() => undefined)
      }
    }
  }
}
