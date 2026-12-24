import type { FormatModule } from '../formatModule'
import { registerFlowFormatModule } from '../formatRegisterHelpers'
import { FB2_CATALOG_ENTRIES } from './catalog'

export const fb2FormatModule: FormatModule = {
  id: 'fb2',
  family: 'flow',
  catalog: FB2_CATALOG_ENTRIES,
  register: (host, context, options) =>
    registerFlowFormatModule(host, context, options, async (mediaHost, flowOptions) => {
      const { registerFb2MediaType } = await import('./index')
      await registerFb2MediaType(mediaHost, flowOptions)
    }),
}
