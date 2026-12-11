import { getHostContext } from '@/hostContext'
import { useTranslator } from '@/services/translator/useTranslator'
import type { FulltextTranslatePrefsDeps } from './prefs'

export const createFulltextPrefsHostDeps = (): FulltextTranslatePrefsDeps => {
  const { apiClient, account, aiQuota, storage, locale, events, httpClient } = getHostContext()
  return {
    kv: storage.kv,
    getTranslator: (type) =>
      useTranslator(
        { apiClient, account, aiQuota, storage, locale, events, httpClient },
        type,
      ),
    getUiLanguage: () => locale.getCurrentLanguage() || 'en',
  }
}
