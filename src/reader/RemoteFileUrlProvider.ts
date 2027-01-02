import type { OpenOptions } from '@foxycape/core/kernal'
import type { IFileUrlProvider } from '@foxycape/core/kernal/services/file/IFileUrlProvider'
import type { IFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { IFilePackageProvider } from './IFilePackageProvider'

/**
 * Resolves a remote {@link FilePackage} when the open url is empty
 * but the bookshelf row has a synced `filePath`.
 */
export class RemoteFileUrlProvider implements IFileUrlProvider {
  constructor(private readonly filePackages?: IFilePackageProvider) {}

  getUrl = async (openOptions: OpenOptions) => {
    if (!openOptions?.id || !this.filePackages) {
      return undefined
    }
    return this.filePackages.get(openOptions.id)
  }
}

/** Shares the package provider that the parser downloads with. */
export const createRemoteFileUrlProvider = (fileUrlParser: IFileUrlParser) =>
  new RemoteFileUrlProvider(
    (fileUrlParser as IFileUrlParser & { filePackages?: IFilePackageProvider }).filePackages,
  )
