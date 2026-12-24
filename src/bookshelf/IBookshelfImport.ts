import type { FileHandle } from '@/fileVisitor'
import type { IBookshelfPorts } from './IBookshelfPorts'
import type { ResourceSource } from './types'

export type BookshelfImportSaveInput = {
  simpleId: string
  folderId?: string
  from: ResourceSource
  customFileId: string
  handle: string
  fileName: string
  extension: string
  size: number
}

export type BookshelfImportStore = {
  runImportBatch: <T>(
    ports: IBookshelfPorts,
    items: readonly T[],
    save: (item: T) => Promise<void>,
    fileName: (item: T) => string,
    classifyFailure: (error: unknown) => string,
  ) => Promise<{
    savedCount: number
    failed: number
    cancelled: boolean
    failure: string
  }>
  saveImportedResource: (
    ports: IBookshelfPorts,
    input: BookshelfImportSaveInput,
  ) => Promise<void>
}

export interface IBookshelfImport {
  runImportBatch: <T>(
    items: readonly T[],
    save: (item: T) => Promise<void>,
    fileName: (item: T) => string,
    classifyFailure: (error: unknown) => string,
  ) => Promise<{
    savedCount: number
    failed: number
    cancelled: boolean
    failure: string
  }>
  saveImportedResource: (input: BookshelfImportSaveInput) => Promise<void>
  importHandles?: (
    handles: FileHandle[],
    folderId?: string,
    displayName?: string | { fileName?: string }[],
  ) => Promise<{ savedCount: number; cancelled: boolean }>
}

export const bookshelfImportFrom = (
  bookshelf: BookshelfImportStore,
  ports: IBookshelfPorts,
): IBookshelfImport => ({
  runImportBatch: (items, save, fileName, classifyFailure) =>
    bookshelf.runImportBatch(ports, items, save, fileName, classifyFailure),
  saveImportedResource: (input) => bookshelf.saveImportedResource(ports, input),
})
