import { useTranslator } from '@/services/translator/useTranslator'
import type { FulltextTranslatePrefsHost } from '@/fulltext-api/ports'
import type { FulltextTranslatePrefsDeps } from './prefs'

export type { FulltextTranslatePrefsHost }

export const createFulltextPrefsHostDeps = (
  host: FulltextTranslatePrefsHost,
): FulltextTranslatePrefsDeps => ({
  kv: host.storage.kv,
  getTranslator: (type) => useTranslator(host, type),
  getUiLanguage: () => host.locale.getCurrentLanguage() || 'en',
})
