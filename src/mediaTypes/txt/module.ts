import type { FormatModule } from '../formatModule'
import { registerFlowFormatModule } from '../formatRegisterHelpers'
import { TEXT_CATALOG_ENTRIES } from './catalog'

export const txtFormatModule: FormatModule = {
  id: 'txt',
  family: 'flow',
  catalog: TEXT_CATALOG_ENTRIES,
  register: (host, context, options) =>
    registerFlowFormatModule(host, context, options, async (mediaHost, flowOptions) => {
      const { registerTextMediaType } = await import('./index')
      await registerTextMediaType(mediaHost, flowOptions)
    }),
}
