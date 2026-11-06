import type { Reader } from '@foxycape/core/kernal'
import type { FulltextTranslatePrefs, ITextTranslator } from './types'

export type TextTranslatorFactory = {
  supports: (reader: Reader) => boolean
  create: (reader: Reader, getPrefs: () => FulltextTranslatePrefs) => ITextTranslator
}

const factories: TextTranslatorFactory[] = []

export const registerTextTranslatorFactory = (factory: TextTranslatorFactory): void => {
  if (!factories.includes(factory)) {
    factories.push(factory)
  }
}

export const canCreateTextTranslator = (reader: Reader): boolean =>
  factories.some((factory) => factory.supports(reader))

export const createTextTranslator = (
  reader: Reader,
  getPrefs: () => FulltextTranslatePrefs,
): ITextTranslator | null => {
  for (const factory of factories) {
    if (!factory.supports(reader)) {
      continue
    }
    return factory.create(reader, getPrefs)
  }
  return null
}
