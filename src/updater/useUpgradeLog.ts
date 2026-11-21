import { computed, ref } from 'vue'
import { AppConstants } from '@/AppConstants'
import { getHostContext, hasHostContext } from '@/hostContext'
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

export const useUpgradeLog = () => {
  const { language } = useLocale()
  const logs = ref<UpgradeLog[]>([])
  const isLoading = ref(false)
  const hasError = ref(false)
  const isEmpty = computed(() => !isLoading.value && !hasError.value && logs.value.length === 0)

  const load = async (mode: 'unread' | 'latest') => {
    isLoading.value = true
    hasError.value = false
    try {
      if (!hasHostContext()) {
        logs.value = []
        return []
      }
      const version = AppConstants.version
      const confirmed = readConfirmedVersion()
      const raw = await fetchUpgradeLogs(getHostContext().apiClient, {
        mode,
        displayLanguage: language.value,
        version,
        minVersion: mode === 'unread' ? confirmed : undefined,
      })
      const limited = mode === 'unread' ? limitUnreadLogs(raw.logs, confirmed) : raw.logs
      const translated = shouldMachineTranslateUpgradeLogs(raw.translateState)
        ? await translateUpgradeLogs(limited, language.value)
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
