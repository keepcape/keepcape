import type { IHostContext } from '@/IHostContext'
import type { MediaTypeHost } from './MediaTypeHost'
import type { RegisterFormatCapabilitiesOptions } from './registerFormatCapabilities'

export type { RegisterFormatCapabilitiesOptions as RegisterAllMediaTypesOptions } from './registerFormatCapabilities'

/** Register every catalog format. App opens use `registerFormatCapabilities` instead. */
export const registerAllMediaTypes = async (
  host: MediaTypeHost,
  context: IHostContext,
  options: RegisterFormatCapabilitiesOptions = {},
) => {
  const { registerFormatCapabilities } = await import('./registerFormatCapabilities')
  const registered = await registerFormatCapabilities(host, undefined, context, options)
  return registered.contentTextColorAlpha
}
