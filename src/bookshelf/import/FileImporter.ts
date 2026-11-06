import type { ISimpleIdProvider } from '@foxycape/core/kernal/services/identity/ISimpleIdProvider'
import type { FileHandle, IFileVisitor } from '@/fileVisitor'
import { getHandleFileName, isFileSystemFileHandle } from '../fileHandle'
import type {
  FileImportOptions,
  FileImportResult,
  IFileImporter,
  PersistImportResult,
} from './IFileImporter'

export class FileImporter implements IFileImporter {
  constructor(
    protected readonly fileVisitor: IFileVisitor,
    protected readonly simpleIdProvider: ISimpleIdProvider,
  ) {}

  importFile = async (source: FileHandle, options?: FileImportOptions): Promise<FileImportResult> => {
    const persisted = await this.persistIfNeeded(source, options)
    const identity = await this.identifyFile(persisted.handle, options)
    return {
      simpleId: identity.simpleId,
      size: identity.size,
      handle: persisted.handle,
      opfs: persisted.opfs,
      fileName: identity.fileName,
    }
  }

  identifyFile = async (source: FileHandle, options?: FileImportOptions) => {
    if (typeof source === 'string') {
      const size = await this.fileVisitor.getFileLength(source)
      if (!size) {
        throw new Error('Unable to access the file')
      }
      const fileName =
        options?.fileName ||
        (await this.fileVisitor.getFileName(source).catch(() => '')) ||
        getHandleFileName(source)
      return {
        simpleId: await this.simpleIdProvider.getSimpleId(source),
        size,
        fileName,
      }
    }
    const file = await this.readImportedFile(source)
    const fileName =
      options?.fileName ||
      (await this.fileVisitor.getFileName(source).catch(() => '')) ||
      (file instanceof File ? file.name : '') ||
      getHandleFileName(source)
    return {
      simpleId: await this.simpleIdProvider.getSimpleId(file),
      size: file.size,
      fileName,
    }
  }

  protected persistIfNeeded = async (
    source: FileHandle,
    _options?: FileImportOptions,
  ): Promise<PersistImportResult> => ({
    handle: source,
    opfs: false,
  })

  protected readImportedFile = async (handle: FileHandle) => {
    if (handle instanceof File) {
      if (!handle.size) {
        throw new Error('Unable to access the file')
      }
      return handle
    }
    if (isFileSystemFileHandle(handle)) {
      const file = await handle.getFile()
      if (!file.size) {
        throw new Error('Unable to access the file')
      }
      return file
    }
    const file = await this.fileVisitor.readFile(handle)
    if (!file?.size) {
      throw new Error('Unable to access the file')
    }
    return file
  }
}
