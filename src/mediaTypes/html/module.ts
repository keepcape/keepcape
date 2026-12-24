import type { FormatModule } from '../formatModule'
import { registerFlowFormatModule } from '../formatRegisterHelpers'
import { HTML_CATALOG_ENTRIES } from './catalog'

export const htmlFormatModule: FormatModule = {
  id: 'html',
  family: 'flow',
  catalog: HTML_CATALOG_ENTRIES,
  register: (host, context, options) =>
    registerFlowFormatModule(host, context, options, async (mediaHost, flowOptions) => {
      const { registerHtmlMediaType } = await import('./index')
      await registerHtmlMediaType(mediaHost, flowOptions)
    }),
}
