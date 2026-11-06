import { getHostContext } from '@/hostContext'
import { getTranslator } from '@/services/translator/createTranslator'
import type { FulltextTranslatePrefsDeps } from './prefs'

export const createFulltextPrefsHostDeps = (): FulltextTranslatePrefsDeps => {
  const { storage, locale } = getHostContext()
  return {
    kv: storage.kv,
    getTranslator,
    getUiLanguage: () => locale.getCurrentLanguage() || 'en',
  }
}
