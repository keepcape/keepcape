import type { IKVStorage } from '@/storage/IKVStorage'
import { registerStoredThemeAlpha } from '@/theme/apply-stored-theme'
import { formatCatalogExtensionsByFamily } from '../formatCatalog'
import type { MediaTypeHost } from '../MediaTypeHost'
import { CustomHtmlOptions } from './CustomHtmlOptions'
import { applyFlowFormat, FlowFormatStore } from './format/flowFormat'
import { registerHtmlInteraction } from './interaction/registerHtmlInteraction'
import { registerHtmlSearcher } from './search/registerHtmlSearcher'
import { registerFlowTextBuilder } from './text/registerFlowTextBuilder'
import { registerHtmlTtsTextProvider } from './text/registerHtmlTtsTextProvider'

export type PreparedFlowMedia = {
  htmlOptions: CustomHtmlOptions
  defaultContentCssVariables?: Map<string, string> | Record<string, string>
  contentTextColorAlpha?: number
}

const preparedByHost = new WeakMap<MediaTypeHost, Promise<PreparedFlowMedia>>()

let themeAlphaRegistered = false

const flowExtensions = new Set(
  formatCatalogExtensionsByFamily('flow').map((extension) => extension.replace(/^\./, '')),
)

const registerHtmlThemeAlpha = () => {
  if (themeAlphaRegistered) {
    return
  }
  themeAlphaRegistered = true
  registerStoredThemeAlpha({
    supports: (extension) => flowExtensions.has((extension ?? '').trim().toLowerCase().replace(/^\./, '')),
    readAlpha: async (storage) => {
      const record = await new FlowFormatStore(storage).getFlowFormat()
      return record?.contentTextColorAlpha
    },
  })
}

const ensureFlowCapabilities = () => {
  registerFlowTextBuilder()
  registerHtmlSearcher()
  registerHtmlTtsTextProvider()
  registerHtmlInteraction()
  registerHtmlThemeAlpha()
}

const loadFlowMedia = async (storage?: IKVStorage): Promise<PreparedFlowMedia> => {
  const stored = storage ? await new FlowFormatStore(storage).getFlowFormat() : undefined
  const applied = applyFlowFormat(stored)
  return {
    htmlOptions: applied.htmlOptions,
    defaultContentCssVariables: applied.styles,
    contentTextColorAlpha: stored?.contentTextColorAlpha,
  }
}

/** Shared flow-format options and process-wide readers. A successful snapshot stays on the host. */
export const prepareFlowMedia = (host: MediaTypeHost, storage?: IKVStorage) => {
  ensureFlowCapabilities()
  const existing = preparedByHost.get(host)
  if (existing) {
    return existing
  }
  const pending = loadFlowMedia(storage).catch((error: unknown) => {
    if (preparedByHost.get(host) === pending) {
      preparedByHost.delete(host)
    }
    throw error
  })
  preparedByHost.set(host, pending)
  return pending
}

export const readPreparedFlowAlpha = async (host: MediaTypeHost) => {
  const prepared = await preparedByHost.get(host)
  return prepared?.contentTextColorAlpha
}
