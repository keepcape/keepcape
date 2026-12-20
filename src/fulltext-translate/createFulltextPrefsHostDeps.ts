import type { ILocale } from '@foxycape/core/kernal'
import type { IStorage } from '@/storage/IStorage'
import { useTranslator } from '@/services/translator/useTranslator'
import type { AiTranslatorContextDeps } from '@/services/translator/useAiTranslator'
import type { FulltextTranslatePrefsDeps } from './prefs'

export type FulltextTranslatePrefsHost = AiTranslatorContextDeps & {
  storage: IStorage
  locale: ILocale
}

export const createFulltextPrefsHostDeps = (
  host: FulltextTranslatePrefsHost,
): FulltextTranslatePrefsDeps => ({
  kv: host.storage.kv,
  getTranslator: (type) => useTranslator(host, type),
  getUiLanguage: () => host.locale.getCurrentLanguage() || 'en',
})
