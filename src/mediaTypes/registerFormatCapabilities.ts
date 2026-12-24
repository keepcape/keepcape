import {
  formatIdForExtension,
  normalizeFormatExtension,
} from './formatCatalog'
import type {
  RegisteredFormatCapabilities,
  RegisterFormatCapabilitiesOptions,
  RegisterFormatCapabilitiesPorts,
} from './formatModule'
import { FORMAT_MODULES, formatModuleById } from './formatModules'
import type { MediaTypeHost } from './MediaTypeHost'

export type {
  RegisteredFormatCapabilities,
  RegisterFormatCapabilitiesOptions,
  RegisterFormatCapabilitiesPorts,
} from './formatModule'

const registerEveryFormat = async (
  host: MediaTypeHost,
  context: RegisterFormatCapabilitiesPorts,
  options: RegisterFormatCapabilitiesOptions,
) => {
  let contentTextColorAlpha: number | undefined
  for (const module of FORMAT_MODULES) {
    const registered = await module.register(host, context, options)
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
  const module = formatModuleById(formatId)
  if (!module) {
    return {}
  }
  return module.register(host, context, options)
}
