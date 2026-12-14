import { computed, ref } from 'vue'
import { AppConstants } from '@/AppConstants'
import type { IApiClient } from '@/api/IApiClient'
import { getHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { readConfirmedVersion, writeConfirmedVersion } from './upgradeConfirmedVersion'
import {
  fetchUpgradeLogs,
  hasUnconfirmedUpgrade,
  limitUnreadLogs,
  shouldMachineTranslateUpgradeLogs,
  translateUpgradeLogs,
  type UpgradeLog,
} from './upgradeLog'

export const useUpgradeLog = (apiClient: IApiClient | undefined) => {
  const { language } = useLocale()
  const logs = ref<UpgradeLog[]>([])
  const isLoading = ref(false)
  const hasError = ref(false)
  const isEmpty = computed(() => !isLoading.value && !hasError.value && logs.value.length === 0)

  const load = async (mode: 'unread' | 'latest') => {
    if (!apiClient) {
      logs.value = []
      isLoading.value = false
      hasError.value = false
      return []
    }
    isLoading.value = true
    hasError.value = false
    try {
      const version = AppConstants.version
      const confirmed = readConfirmedVersion()
      const raw = await fetchUpgradeLogs(apiClient, {
        mode,
        displayLanguage: language.value,
        version,
        minVersion: mode === 'unread' ? confirmed : undefined,
      })
      const limited = mode === 'unread' ? limitUnreadLogs(raw.logs, confirmed) : raw.logs
      const translated = shouldMachineTranslateUpgradeLogs(raw.translateState)
        ? await translateUpgradeLogs(limited, language.value, {
            translator: (() => {
              const { apiClient, account, aiQuota, storage, locale, events, httpClient } = getHostContext()
              return { apiClient, account, aiQuota, storage, locale, events, httpClient }
            })(),
          })
        : limited
      logs.value = translated
      return translated
    } catch {
      hasError.value = true
      logs.value = []
      return []
    } finally {
      isLoading.value = false
    }
  }

  const loadLatest = () => load('latest')
  const loadUnread = () => load('unread')

  const confirmCurrentVersion = () => {
    writeConfirmedVersion(AppConstants.version)
  }

  const needsUnreadPopup = () => hasUnconfirmedUpgrade(AppConstants.version, readConfirmedVersion())

  return {
    logs,
    isLoading,
    hasError,
    isEmpty,
    loadLatest,
    loadUnread,
    confirmCurrentVersion,
    needsUnreadPopup,
  }
}
