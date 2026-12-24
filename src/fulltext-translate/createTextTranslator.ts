import type { Reader } from '@foxycape/core/kernal'
import type { FulltextTranslateRuntimeDeps } from './BaseTextTranslator'
import { registerHtmlTextTranslator } from './html/registerHtmlTextTranslator'
import type { FulltextTranslatePrefs, ITextTranslator } from './types'

export type TextTranslatorFactory = {
  supports: (reader: Reader) => boolean
  create: (
    reader: Reader,
    getPrefs: () => FulltextTranslatePrefs,
    runtime: FulltextTranslateRuntimeDeps,
  ) => ITextTranslator
}

const factories: TextTranslatorFactory[] = []

export const registerTextTranslatorFactory = (factory: TextTranslatorFactory): void => {
  if (!factories.includes(factory)) {
    factories.push(factory)
  }
}

const ensureHtmlTextTranslator = () => {
  registerHtmlTextTranslator()
}

export const canCreateTextTranslator = (reader: Reader): boolean => {
  ensureHtmlTextTranslator()
  return factories.some((factory) => factory.supports(reader))
}

export const createTextTranslator = (
  reader: Reader,
  getPrefs: () => FulltextTranslatePrefs,
  runtime: FulltextTranslateRuntimeDeps,
): ITextTranslator | null => {
  ensureHtmlTextTranslator()
  for (const factory of factories) {
    if (!factory.supports(reader)) {
      continue
    }
    return factory.create(reader, getPrefs, runtime)
  }
  return null
}
