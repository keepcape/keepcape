import type { FormatModule } from '../formatModule'
import { registerFlowFormatModule } from '../formatRegisterHelpers'
import { EPUB_CATALOG_ENTRIES } from './catalog'

export const epubFormatModule: FormatModule = {
  id: 'epub',
  family: 'flow',
  catalog: EPUB_CATALOG_ENTRIES,
  register: (host, context, options) =>
    registerFlowFormatModule(host, context, options, async (mediaHost, flowOptions) => {
      const { registerEpubMediaType } = await import('./index')
      await registerEpubMediaType(mediaHost, flowOptions)
    }),
}
