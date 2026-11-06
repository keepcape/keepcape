import { AppConstants } from '@/AppConstants'
import { getHostContext } from '@/hostContext'
import { FileLoader, Options } from '@foxycape/core/kernal'
import { createRemoteFileUrlProvider } from './RemoteFileUrlProvider'
import { WebFileUrlParser } from './WebFileUrlParser'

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
    fileUrlParser:
      host.fileUrlParser ??
      new WebFileUrlParser(host.httpClient, host.internalUrlBuilder, host.locale),
    fileUrlProvider: createRemoteFileUrlProvider(),
  })
  const { registerAllMediaTypes } = await import('@/mediaTypes/registerAll')
  await registerAllMediaTypes(loader, host, {
    promptPdfPassword: false,
  })
  return loader
}
