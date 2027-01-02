import { vi } from 'vitest'
import { MemoryFileStorage } from '@/data-sync/MemoryFileStorage'
import type { IFileStorage } from '@/data-sync/sync-source/storage/IFileStorage'
import type { IFileVisitor } from '@/fileVisitor'
import type { BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'
import { SyncFilePackageProvider } from '@/reader/SyncFilePackageProvider'
import type { Resource } from '@/resource'

export const syncedFilePath = `files/ab/ab${'0'.repeat(38)}`

/** One synced book in memory storage, served through the real package provider. */
export const createSyncedBook = async (text = 'cloud-bytes', extra: Partial<Resource> = {}) => {
  const files = new MemoryFileStorage()
  await files.writeText(syncedFilePath, text)
  const download = vi.spyOn(files, 'downloadFile')
  const resource: Resource = {
    id: 1,
    simpleId: 'simple-1',
    extension: '.epub',
    fileName: 'book.epub',
    size: text.length,
    filePath: syncedFilePath,
    ...extra,
  }
  const lookup = {
    owner: { getOwnerId: async () => 'user-a' },
    storage: {
      resource: {
        getBySimpleId: async (_owner: string, id: string) =>
          id === resource.simpleId ? resource : undefined,
      },
    },
  } as unknown as BookshelfResourceLookup
  const current: { files: IFileStorage } = { files }
  const filePackages = new SyncFilePackageProvider({ lookup, getFiles: () => current.files })
  return { files, download, resource, lookup, current, filePackages }
}

/** In-memory visitor whose relative saves land under `cacheDir`. */
export const createCacheVisitor = (cacheDir = 'cache/') => {
  const stored = new Map<string, Blob>()
  const saveFile = vi.fn(async (data: Blob, name: string) => {
    stored.set(`${cacheDir}${name}`, data)
    return `${cacheDir}${name}`
  })
  const visitor = {
    supportFileSystem: () => true,
    getCacheDirectory: async () => cacheDir,
    saveFile,
    downloadFile: vi.fn(),
    exists: async (path: string) => stored.has(path),
    readFile: async (path: string) => stored.get(path) ?? new Blob(),
    getFileLength: async (path: string) => stored.get(path)?.size ?? 0,
    deleteFile: async (path: string) => {
      stored.delete(path)
    },
  } as unknown as IFileVisitor
  return { stored, saveFile, visitor }
}
