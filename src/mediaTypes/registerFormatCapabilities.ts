import type { IDevice, IFontLoader } from '@foxycape/core/kernal'
import type { ImageSource } from '@/image/IImage'
import type { ICollectedImage } from '@/image/ICollectedImage'
import type { ISaveImage } from '@/image/ISaveImage'
import type { IFileVisitor } from '@/fileVisitor'
import type { IOwner } from '@/identity/IOwner'
import type { IFontActivator } from '@/services/font/IFontActivator'
import type { IStorage } from '@/storage/IStorage'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import type { IAppWindow } from '@/window/IAppWindow'
import {
  formatCatalogIds,
  formatIdForExtension,
  normalizeFormatExtension,
  type FormatId,
} from './formatCatalog'
import type { MediaTypeHost } from './MediaTypeHost'
import type { CustomHtmlOptions } from './html/CustomHtmlOptions'
import type { CustomPdfOptions } from './pdf/CustomPdfOptions'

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
  }
}

const imageViewerChromeFrom = (context: RegisterFormatCapabilitiesPorts) => ({
  isMacOs: context.device.getOS(true) === 'macos',
  appWindow: context.appWindow,
})

const flowOptionsFrom = (
  context: RegisterFormatCapabilitiesPorts,
  options: RegisterFormatCapabilitiesOptions,
) => ({
  htmlOptions: options.htmlOptions,
  defaultContentCssVariables: options.defaultContentCssVariables,
  storage: context.storage.kv,
  rendererServices: {
    fontLoader: context.fontLoader,
    fontActivator: context.fontActivator,
    kv: context.storage.kv,
    probeImageSize: (source: ImageSource) => context.globalWorker.getImageSize(source),
    share: context.fileVisitor,
    chrome: imageViewerChromeFrom(context),
    imageSize: context.storage.imageSize,
    getOwnerId: () => context.owner.getOwnerId(),
    saveImage: context.services.saveImage,
    collectedImage: context.services.collectedImage,
    chatImage: context.globalWorker,
  },
})

const createSpineTextsFileStore = async (context: RegisterFormatCapabilitiesPorts) => {
  const { SpineTextsFileStore } = await import('@/services/texts/SpineTextsFileStore')
  return new SpineTextsFileStore(context.fileVisitor, async (simpleId) => {
    const ownerId = await context.owner.getOwnerId()
    const row = await context.storage.resource.getBySimpleId(ownerId, simpleId)
    return row != null
  })
}

const registerFlowSpineTexts = async (context: RegisterFormatCapabilitiesPorts) => {
  const { registerFlowTextBuilder } = await import('./html/text/registerFlowTextBuilder')
  registerFlowTextBuilder(await createSpineTextsFileStore(context))
}

const registerFlowFormat = async (
  formatId: Exclude<FormatId, 'pdf'>,
  host: MediaTypeHost,
  context: RegisterFormatCapabilitiesPorts,
  options: RegisterFormatCapabilitiesOptions,
) => {
  await registerFlowSpineTexts(context)
  const flowOptions = flowOptionsFrom(context, options)
  switch (formatId) {
    case 'html': {
      const { registerHtmlMediaType } = await import('./html')
      await registerHtmlMediaType(host, flowOptions)
      return
    }
    case 'epub': {
      const { registerEpubMediaType } = await import('./epub')
      await registerEpubMediaType(host, flowOptions)
      return
    }
    case 'fb2': {
      const { registerFb2MediaType } = await import('./fb2')
      await registerFb2MediaType(host, flowOptions)
      return
    }
    case 'mobi': {
      const { registerMobiMediaType } = await import('./mobi')
      await registerMobiMediaType(host, flowOptions)
      return
    }
    case 'txt': {
      const { registerTextMediaType } = await import('./txt')
      await registerTextMediaType(host, flowOptions)
      return
    }
    default: {
      const unreachable: never = formatId
      return unreachable
    }
  }
}

const registerFormatById = async (
  host: MediaTypeHost,
  formatId: FormatId,
  context: RegisterFormatCapabilitiesPorts,
  options: RegisterFormatCapabilitiesOptions,
): Promise<RegisteredFormatCapabilities> => {
  if (formatId === 'pdf') {
    const { registerPdfMediaType } = await import('./pdf')
    await registerPdfMediaType(host, {
      pdfOptions: options.pdfOptions,
      storage: context.storage.kv,
      promptPdfPassword: options.promptPdfPassword,
      baseUrl: context.baseUrl,
      spineTextsFileStore: await createSpineTextsFileStore(context),
      encodeCover: (source, encodeOptions) => context.globalWorker.canvasToBlob(source, encodeOptions),
      share: context.fileVisitor,
      chrome: imageViewerChromeFrom(context),
      saveImage: context.services.saveImage,
      collectedImage: context.services.collectedImage,
      chatImage: context.globalWorker,
    })
    return {}
  }
  await registerFlowFormat(formatId, host, context, options)
  const { readPreparedFlowAlpha } = await import('./html/prepareFlowMedia')
  return { contentTextColorAlpha: await readPreparedFlowAlpha(host) }
}

const registerEveryFormat = async (
  host: MediaTypeHost,
  context: RegisterFormatCapabilitiesPorts,
  options: RegisterFormatCapabilitiesOptions,
) => {
  let contentTextColorAlpha: number | undefined
  for (const formatId of formatCatalogIds()) {
    const registered = await registerFormatById(host, formatId, context, options)
    if (contentTextColorAlpha === undefined && registered.contentTextColorAlpha !== undefined) {
      contentTextColorAlpha = registered.contentTextColorAlpha
    }
  }
  return { contentTextColorAlpha }
}

/**
 * Bind one format's parser and reader capabilities to this host.
 * An empty extension registers every format in the catalog.
 */
export const registerFormatCapabilities = async (
  host: MediaTypeHost,
  extension: string | undefined,
  context: RegisterFormatCapabilitiesPorts,
  options: RegisterFormatCapabilitiesOptions = {},
): Promise<RegisteredFormatCapabilities> => {
  const normalized = normalizeFormatExtension(extension)
  if (!normalized) {
    return registerEveryFormat(host, context, options)
  }
  const formatId = formatIdForExtension(normalized)
  if (!formatId) {
    return {}
  }
  return registerFormatById(host, formatId, context, options)
}
