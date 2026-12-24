import { computed, getCurrentScope, onScopeDispose, ref, watch } from 'vue'
import { Monitor, Moon, Sun } from '@lucide/vue'
import { formatFileSize } from '@foxycape/core/kernal/common/data'
import { Language } from '@foxycape/core/kernal'
import { useLocale } from '@/i18n'
import { useSettingsStore } from '@/stores'
import type { ColorScheme, IAppSettings } from '@/settings'
import type { IAppCache } from '@/cache'
import type { IFileVisitor } from '@/fileVisitor'
import {
  canUseAppCache,
  getAppCacheSnapshot,
  listAppCacheItems,
  subscribeAppCacheChange,
} from '@/app-shell/appCache'

const snapshotTotalSize = (cache?: IAppCache) => {
  const items = getAppCacheSnapshot(cache)
  if (!items) {
    return null
  }
  return items.reduce((sum, item) => sum + item.size, 0)
}

export const useAppAppearance = (options?: {
  refreshWhen?: () => boolean
  locale?: { getSupportedLanguages: () => Language[] }
  settingsHub?: IAppSettings
  appCache?: IAppCache
  fileVisitor?: IFileVisitor
}) => {
  const { t, language } = useLocale()
  const settings = useSettingsStore()
  const cacheTotalSize = ref<number | null>(snapshotTotalSize(options?.appCache))
  const isCacheSizeLoading = ref(false)

  const colorSchemeOptions = computed(() => [
    { value: 'light', label: t('app.themeLight', 'Light') },
    { value: 'dark', label: t('app.themeDark', 'Dark') },
    { value: 'system', label: t('app.themeSystem', 'System') },
  ])

  const languages = computed(() => {
    const items = options?.locale?.getSupportedLanguages() ?? []
    if (items.length > 0) {
      return items
    }
    return [new Language('zh-cn', '简体中文'), new Language('en-us', 'English')]
  })

  const languageOptions = computed(() =>
    languages.value.map((item) => ({
      value: item.code.replace('_', '-').toLowerCase(),
      label: item.nativeTitle || item.title || item.code,
    })),
  )

  const currentLanguage = computed(() => language.value.replace('_', '-').toLowerCase())

  const themeIcon = computed(() => {
    if (settings.colorScheme === 'dark') {
      return Moon
    }
    if (settings.colorScheme === 'system') {
      return Monitor
    }
    return Sun
  })

  const canClearCache = computed(() => canUseAppCache(options?.fileVisitor))

  let refreshToken = 0
  const refreshCacheSize = async () => {
    const token = ++refreshToken
    if (!canClearCache.value) {
      cacheTotalSize.value = 0
      isCacheSizeLoading.value = false
      return
    }
    isCacheSizeLoading.value = true
    try {
      const items = await listAppCacheItems(options?.appCache, true)
      if (token !== refreshToken) {
        return
      }
      cacheTotalSize.value = items.reduce((sum, item) => sum + item.size, 0)
    } finally {
      if (token === refreshToken) {
        isCacheSizeLoading.value = false
      }
    }
  }

  const cacheSizeLabel = computed(() =>
    cacheTotalSize.value != null ? formatFileSize(cacheTotalSize.value) : '',
  )

  const onSelectScheme = async (colorScheme: string) => {
    if (!options?.settingsHub) {
      return
    }
    await settings.setColorScheme(options.settingsHub, colorScheme as ColorScheme)
  }

  const onSelectLanguage = async (code: string) => {
    if (!options?.settingsHub) {
      return
    }
    await settings.setLocale(options.settingsHub, code)
  }

  const applySnapshotSize = () => {
    const next = snapshotTotalSize(options?.appCache)
    if (next != null) {
      cacheTotalSize.value = next
    }
  }

  const unsubscribeCacheChange = subscribeAppCacheChange(options?.appCache, () => {
    applySnapshotSize()
    if (!options?.refreshWhen || options.refreshWhen()) {
      void refreshCacheSize()
    }
  })
  if (getCurrentScope()) {
    onScopeDispose(unsubscribeCacheChange)
  }

  if (options?.refreshWhen) {
    watch(options.refreshWhen, (shouldRefresh) => {
      if (shouldRefresh) {
        void refreshCacheSize()
      }
    }, { immediate: true })
  }

  return {
    settings,
    colorSchemeOptions,
    languageOptions,
    currentLanguage,
    themeIcon,
    canClearCache,
    isCacheSizeLoading,
    cacheSizeLabel,
    refreshCacheSize,
    onSelectScheme,
    onSelectLanguage,
  }
}
