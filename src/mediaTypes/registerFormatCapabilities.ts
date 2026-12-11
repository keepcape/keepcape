import type { IHostContext } from '@/IHostContext'
import type { ImageSource } from '@/image/IImage'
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

const imageViewerChromeFrom = (context: IHostContext) => ({
  isMacOs: context.device.getOS(true) === 'macos',
  appWindow: context.appWindow,
})

const flowOptionsFrom = (context: IHostContext, options: RegisterFormatCapabilitiesOptions) => ({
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
  },
})

const createSpineTextsFileStore = async (context: IHostContext) => {
  const { SpineTextsFileStore } = await import('@/services/texts/SpineTextsFileStore')
  return new SpineTextsFileStore(context.fileVisitor, async (simpleId) => {
    const ownerId = await context.owner.getOwnerId()
    const row = await context.storage.resource.getBySimpleId(ownerId, simpleId)
    return row != null
  })
}

const registerFlowSpineTexts = async (context: IHostContext) => {
  const { registerFlowTextBuilder } = await import('./html/text/registerFlowTextBuilder')
  registerFlowTextBuilder(await createSpineTextsFileStore(context))
}

const registerFlowFormat = async (
  formatId: Exclude<FormatId, 'pdf'>,
  host: MediaTypeHost,
  context: IHostContext,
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
  context: IHostContext,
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
    })
    return {}
  }
  await registerFlowFormat(formatId, host, context, options)
  const { readPreparedFlowAlpha } = await import('./html/prepareFlowMedia')
  return { contentTextColorAlpha: await readPreparedFlowAlpha(host) }
}

const registerEveryFormat = async (
  host: MediaTypeHost,
  context: IHostContext,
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
  context: IHostContext,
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
