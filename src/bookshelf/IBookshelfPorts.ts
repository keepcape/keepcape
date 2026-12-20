import type { IDevice, IEventEmitter } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { IFileVisitor } from '@/fileVisitor'
import type { IOwner } from '@/identity/IOwner'
import type { IFileImporter } from '@/resource'
import type { IStorage } from '@/storage/IStorage'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import type { IDataSynchronizer } from '@/cloud'
import type { IGoogleDrive } from './google-drive/IGoogleDrive'
import type { ICollectedImage } from '@/image/ICollectedImage'
import type { CoverExtractPorts } from './cover/extractResourceCover'

export type IBookshelfPorts = CoverExtractPorts & {
  storage: IStorage
  owner: IOwner
  fileVisitor: IFileVisitor
  fileImporter: IFileImporter
  events: IEventEmitter
  cloudSynchronizer?: IDataSynchronizer
  googleDrive: IGoogleDrive
  collectedImage: ICollectedImage
  supportChooseDirectories?: () => boolean
  device: IDevice
  httpClient: IHttpClient
  fileUrlParser: IFileUrlParser
  globalWorker: IGlobalWorker
}

export type BookshelfPortsSource = {
  storage: IStorage
  owner: IOwner
  fileVisitor: IFileVisitor
  fileImporter: IFileImporter
  events: IEventEmitter
  cloudSynchronizer?: IDataSynchronizer
  supportChooseDirectories?: () => boolean
  device: IDevice
  httpClient: IHttpClient
  fileUrlParser: IFileUrlParser
  globalWorker: IGlobalWorker
  baseUrl: string
  preventCacheHash: string
  locale: CoverExtractPorts['locale']
  internalUrlBuilder: CoverExtractPorts['internalUrlBuilder']
  crypto: CoverExtractPorts['crypto']
  apiClient: CoverExtractPorts['apiClient']
  fontLoader: CoverExtractPorts['fontLoader']
  fontActivator: CoverExtractPorts['fontActivator']
  appWindow?: CoverExtractPorts['appWindow']
  services: {
    googleDrive: IGoogleDrive
    collectedImage: ICollectedImage
    saveImage: CoverExtractPorts['services']['saveImage']
  }
}

export const toBookshelfPorts = (source: BookshelfPortsSource): IBookshelfPorts => ({
  ...source,
  googleDrive: source.services.googleDrive,
  collectedImage: source.services.collectedImage,
})
