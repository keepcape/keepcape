import type { ImageSource } from '@/image/IImage'
import type {
  RegisterFormatCapabilitiesOptions,
  RegisterFormatCapabilitiesPorts,
} from './formatModule'
import type { MediaTypeHost } from './MediaTypeHost'

export const imageViewerChromeFrom = (context: RegisterFormatCapabilitiesPorts) => ({
  isMacOs: context.device.getOS(true) === 'macos',
  appWindow: context.appWindow,
})

export const flowOptionsFrom = (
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
    askAiImage: context.services.askAiImage,
    markerLookup: context.services.markerLookup,
    history: context.history,
  },
})

export const createSpineTextsFileStore = async (context: RegisterFormatCapabilitiesPorts) => {
  const { SpineTextsFileStore } = await import('@/services/texts/SpineTextsFileStore')
  return new SpineTextsFileStore(context.fileVisitor, async (simpleId) => {
    const ownerId = await context.owner.getOwnerId()
    const row = await context.storage.resource.getBySimpleId(ownerId, simpleId)
    return row != null
  })
}

export const registerFlowSpineTexts = async (context: RegisterFormatCapabilitiesPorts) => {
  const { registerFlowTextBuilder } = await import('./html/text/registerFlowTextBuilder')
  registerFlowTextBuilder(await createSpineTextsFileStore(context))
}

export const registerFlowFormatModule = async (
  host: MediaTypeHost,
  context: RegisterFormatCapabilitiesPorts,
  options: RegisterFormatCapabilitiesOptions,
  register: (
    host: MediaTypeHost,
    flowOptions: ReturnType<typeof flowOptionsFrom>,
  ) => Promise<unknown>,
) => {
  await registerFlowSpineTexts(context)
  await register(host, flowOptionsFrom(context, options))
  const { readPreparedFlowAlpha } = await import('./html/prepareFlowMedia')
  return { contentTextColorAlpha: await readPreparedFlowAlpha(host) }
}
