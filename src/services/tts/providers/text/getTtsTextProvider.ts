import type { Reader } from '@foxycape/core/kernal'
import type { FulltextCompatContext } from '@/fulltext-translate/compat/types'
import type { ITtsTextProvider } from '../../ITtsTextProvider'

export interface GetTtsTextProviderOptions {
  getHighlightWord?: () => boolean
  fulltext?: FulltextCompatContext
}

export type TtsTextProviderFactory = (
  reader: Reader,
  options?: GetTtsTextProviderOptions,
) => Promise<ITtsTextProvider | null | undefined> | ITtsTextProvider | null | undefined

const factories: TtsTextProviderFactory[] = []

export const registerTtsTextProviderFactory = (factory: TtsTextProviderFactory): void => {
  if (!factories.includes(factory)) {
    factories.push(factory)
  }
}

export const getTtsTextProvider = async (
  reader: Reader,
  options?: GetTtsTextProviderOptions,
): Promise<ITtsTextProvider | undefined> => {
  for (const factory of factories) {
    const provider = await factory(reader, options)
    if (provider) {
      return provider
    }
  }
  return undefined
}
