import type { FormatModule } from '../formatModule'
import {
  createSpineTextsFileStore,
  imageViewerChromeFrom,
} from '../formatRegisterHelpers'
import { PDF_CATALOG_ENTRIES } from './catalog'

export const pdfFormatModule: FormatModule = {
  id: 'pdf',
  family: 'pdf',
  catalog: PDF_CATALOG_ENTRIES,
  register: async (host, context, options) => {
    const { registerPdfMediaType } = await import('./index')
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
      askAiImage: context.services.askAiImage,
      markerLookup: context.services.markerLookup,
      pdfPasswordPrompt: context.pdfPasswordPrompt,
      history: context.history,
    })
    return {}
  },
}
