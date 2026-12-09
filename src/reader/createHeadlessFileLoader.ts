import { AppConstants } from '@/AppConstants'
import { getHostContext } from '@/hostContext'
import { FileLoader, Options } from '@foxycape/core/kernal'
import { FilePackageProvider } from './FilePackageProvider'
import { createRemoteFileUrlProvider } from './RemoteFileUrlProvider'

export const createHeadlessFileLoader = async (): Promise<FileLoader> => {
  const host = getHostContext()
  const options = new Options()
  if (!options.baseUrl) {
    options.baseUrl = host.baseUrl
  }
  if (!options.preventCacheHash) {
    options.preventCacheHash = host.preventCacheHash
  }
  if (!options.version) {
    options.version = AppConstants.version
  }
  const loader = new FileLoader(options, {
    device: host.device,
    locale: host.locale,
    httpClient: host.httpClient,
    internalUrlBuilder: host.internalUrlBuilder,
    crypto: host.crypto,
    fileUrlParser: host.fileUrlParser,
    fileUrlProvider: createRemoteFileUrlProvider(
      new FilePackageProvider({ apiClient: host.apiClient }),
    ),
  })
  const { registerAllMediaTypes } = await import('@/mediaTypes/registerAll')
  await registerAllMediaTypes(loader, host, {
    promptPdfPassword: false,
  })
  return loader
}
