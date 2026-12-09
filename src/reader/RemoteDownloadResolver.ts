import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'

export type RemoteFetchTarget = {
  url: string
  options?: FileUrlParserOptions
}

/**
 * A netdisk or other remote shelf source.
 * The file parser tries each resolver in order and does not know the provider.
 */
export type RemoteDownloadResolver = {
  /**
   * Rewrite a shelf file into a direct URL.
   * Undefined means this resolver does not own the file.
   */
  prepareDirectFetch?: (options?: FileUrlParserOptions) => Promise<RemoteFetchTarget | undefined>
  /**
   * Attach credentials, then run the download.
   * Pass the options through when this resolver does not own the file.
   */
  authorize?: <T>(
    options: FileUrlParserOptions | undefined,
    run: (prepared: FileUrlParserOptions | undefined) => Promise<T>,
  ) => Promise<T>
}
