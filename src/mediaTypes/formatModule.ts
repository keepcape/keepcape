import type { IDevice, IFontLoader } from '@foxycape/core/kernal'
import type { ICollectedImage } from '@/image/ICollectedImage'
import type { ISaveImage } from '@/image/ISaveImage'
import type { IAskAiImage } from '@/image/askAi/IAskAiImage'
import type { IReaderMarkerLookup } from '@/services/mark/IReaderMarkerLookup'
import type { IMobileHistoryPort } from '@/reader-api/IMobileHistoryPort'
import type { IPdfPasswordPrompt } from './pdf/IPdfPasswordPrompt'
import type { IFileVisitor } from '@/fileVisitor'
import type { IOwner } from '@/identity/IOwner'
import type { IFontActivator } from '@/services/font/IFontActivator'
import type { IStorage } from '@/storage/IStorage'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import type { IAppWindow } from '@/window/IAppWindow'
import type { MediaTypeHost } from './MediaTypeHost'
import type { CustomHtmlOptions } from './html/CustomHtmlOptions'
import type { CustomPdfOptions } from './pdf/CustomPdfOptions'

export type FormatId = string

export type FormatFamily = 'flow' | 'pdf'

export type FormatCatalogEntry = {
  extension: string
  formatId: FormatId
  cover?: string
  tabIcon?: string
  fileIcon?: string
}

export type RegisterFormatCapabilitiesOptions = {
  htmlOptions?: CustomHtmlOptions
  pdfOptions?: CustomPdfOptions
  defaultContentCssVariables?: Map<string, string> | Record<string, string>
  /** Bind the browser password prompt. Defaults to true for Reader hosts. */
  promptPdfPassword?: boolean
}

export type RegisteredFormatCapabilities = {
  contentTextColorAlpha?: number
}

export type RegisterFormatCapabilitiesPorts = {
  device: Pick<IDevice, 'getOS'>
  appWindow?: IAppWindow
  storage: Pick<IStorage, 'kv' | 'imageSize' | 'resource'>
  fontLoader: IFontLoader
  fontActivator: IFontActivator
  globalWorker: Pick<
    IGlobalWorker,
    'getImageSize' | 'canvasToBlob' | 'resizeImage' | 'compressImage' | 'computeFileHash'
  >
  fileVisitor: IFileVisitor
  owner: IOwner
  baseUrl: string
  services: {
    saveImage: ISaveImage
    collectedImage: ICollectedImage
    askAiImage?: IAskAiImage
    markerLookup: IReaderMarkerLookup
  }
  pdfPasswordPrompt?: IPdfPasswordPrompt
  history?: IMobileHistoryPort
}

export type FormatModule = {
  id: FormatId
  family: FormatFamily
  catalog: readonly FormatCatalogEntry[]
  register: (
    host: MediaTypeHost,
    context: RegisterFormatCapabilitiesPorts,
    options: RegisterFormatCapabilitiesOptions,
  ) => Promise<RegisteredFormatCapabilities>
}
