import type { FileHandle } from '@/fileVisitor/IFileVisitor'

export type FileImportResult = {
  simpleId: string
  resourceId?: string
  size: number
  handle: FileHandle
  opfs: boolean
  fileName: string
}

export type FileIdentity = {
  simpleId: string
  size: number
  fileName: string
}

export type FileImportOptions = {
  fileName?: string
  /** Copy the source into app-private storage before it is added to the shelf. */
  copyIntoApp?: boolean
}

export interface IFileImporter {
  importFile: (source: FileHandle, options?: FileImportOptions) => Promise<FileImportResult>
  /** Read enough of the file to identify it, without copying it into the app. */
  identifyFile: (source: FileHandle, options?: FileImportOptions) => Promise<FileIdentity>
}

export type PersistImportResult = {
  handle: FileHandle
  opfs: boolean
}
