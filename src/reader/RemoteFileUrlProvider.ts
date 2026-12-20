import type { OpenOptions } from '@foxycape/core/kernal'
import type { IFileUrlProvider } from '@foxycape/core/kernal/services/file/IFileUrlProvider'
import type { Resource } from '@/resource'
import type { IFilePackageProvider } from './IFilePackageProvider'
import { lookupBookshelfResource, type BookshelfResourceLookup } from './lookupBookshelfResource'

export type RemoteFileUrlProviderDeps = {
  getResource: (ids: { simpleId?: string }) => Promise<Resource | undefined>
  filePackages: IFilePackageProvider
}

/**
 * Resolves a remote {@link FilePackage} when the open url is empty
 * but the bookshelf row has an official OSS id.
 */
export class RemoteFileUrlProvider implements IFileUrlProvider {
  constructor(private readonly deps: RemoteFileUrlProviderDeps) {}

  getUrl = async (openOptions: OpenOptions) => {
    if (!openOptions?.id) {
      return undefined
    }
    const resource = await this.deps.getResource({
      simpleId: openOptions.id,
    })
    const packageId = resource?.remoteResourceId?.trim()
    if (!packageId) {
      return undefined
    }
    return this.deps.filePackages.get(packageId)
  }
}

export const createRemoteFileUrlProvider = (
  filePackages: IFilePackageProvider,
  lookup?: BookshelfResourceLookup,
) =>
  new RemoteFileUrlProvider({
    getResource: (ids) => lookupBookshelfResource(ids, lookup),
    filePackages,
  })
