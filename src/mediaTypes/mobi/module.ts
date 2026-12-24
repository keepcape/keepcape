import type { FormatModule } from '../formatModule'
import { registerFlowFormatModule } from '../formatRegisterHelpers'
import { MOBI_CATALOG_ENTRIES } from './catalog'

export const mobiFormatModule: FormatModule = {
  id: 'mobi',
  family: 'flow',
  catalog: MOBI_CATALOG_ENTRIES,
  register: (host, context, options) =>
    registerFlowFormatModule(host, context, options, async (mediaHost, flowOptions) => {
      const { registerMobiMediaType } = await import('./index')
      await registerMobiMediaType(mediaHost, flowOptions)
    }),
}
