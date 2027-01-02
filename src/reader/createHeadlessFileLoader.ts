import { AppConstants } from '@/AppConstants'
import { FileLoader, Options, type IDevice, type ILocale } from '@foxycape/core/kernal'
import type { ICrypto } from '@foxycape/core/kernal/crypto/ICrypto'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IInternalUrlBuilder } from '@foxycape/core/kernal/services/internalUrlBuilder/IInternalUrlBuilder'
import type { IFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { createRemoteFileUrlProvider } from './RemoteFileUrlProvider'

export type HeadlessFileLoaderPorts = {
  baseUrl: string
  preventCacheHash: string
  device: IDevice
  locale: ILocale
  httpClient: IHttpClient
  internalUrlBuilder: IInternalUrlBuilder
  crypto: ICrypto
  fileUrlParser: IFileUrlParser
}

export const createHeadlessFileLoader = async (ports: HeadlessFileLoaderPorts): Promise<FileLoader> => {
  const options = new Options()
  if (!options.baseUrl) {
    options.baseUrl = ports.baseUrl
  }
  if (!options.preventCacheHash) {
    options.preventCacheHash = ports.preventCacheHash
  }
  if (!options.version) {
    options.version = AppConstants.version
  }
  const loader = new FileLoader(options, {
    device: ports.device,
    locale: ports.locale,
    httpClient: ports.httpClient,
    internalUrlBuilder: ports.internalUrlBuilder,
    crypto: ports.crypto,
    fileUrlParser: ports.fileUrlParser,
    fileUrlProvider: createRemoteFileUrlProvider(ports.fileUrlParser),
  })
  return loader
}
