import type { FilePackage } from '@foxycape/core/kernal'
import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'

export interface IFilePackageProvider {
  get(resourceId: string, force?: boolean): Promise<FilePackage | undefined>
  /**
   * Bytes of a package whose `fileUrl` is not fetchable over HTTP.
   * Providers with this method are keyed by the bookshelf `simpleId`.
   */
  download?(resourceId: string, options?: FileUrlParserOptions): Promise<Blob>
}
