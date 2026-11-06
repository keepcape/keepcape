import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { getHostContext, hasHostContext } from '@/hostContext'
import {
  APPEARANCE_DEFAULTS,
  READER_DEFAULTS,
  TABS_DEFAULTS,
  type AppearancePatch,
  type AppearanceSettings,
  type ColorScheme,
  type ReaderChromePatch,
  type ReaderChromeSettings,
  type TabsPatch,
  type TabsSettings,
} from '@/settings'

export const useSettingsStore = defineStore('settings', () => {
  const appearance = ref<AppearanceSettings>({ ...APPEARANCE_DEFAULTS })
  const tabs = ref<TabsSettings>({ ...TABS_DEFAULTS })
  const reader = ref<ReaderChromeSettings>({ ...READER_DEFAULTS })
  let unsubscribe: (() => void) | undefined

  const bindHub = () => {
    if (!hasHostContext()) {
      return false
    }
    const hub = getHostContext().settings
    appearance.value = { ...hub.appearance }
    tabs.value = { ...hub.tabs }
    reader.value = { ...hub.reader }
    if (!unsubscribe) {
      unsubscribe = hub.subscribe((change) => {
        if (change.namespace === 'appearance') {
          appearance.value = { ...hub.appearance }
        }
        if (change.namespace === 'tabs') {
          tabs.value = { ...hub.tabs }
        }
        if (change.namespace === 'reader') {
          reader.value = { ...hub.reader }
        }
      })
    }
    return true
  }

  bindHub()

  const patchAppearance = async (patch: AppearancePatch) => {
    if (!bindHub()) {
      throw new Error('AppHost has not been started. Call start() first.')
    }
    await getHostContext().settings.patchAppearance(patch)
  }

  const setLocale = async (next: string) => {
    await patchAppearance({ language: next })
  }

  const setColorScheme = async (colorScheme: ColorScheme) => {
    await patchAppearance({ colorScheme })
  }

  const patchTabs = async (patch: TabsPatch) => {
    if (!bindHub()) {
      throw new Error('AppHost has not been started. Call start() first.')
    }
    await getHostContext().settings.patchTabs(patch)
  }

  const patchReader = async (patch: ReaderChromePatch) => {
    if (!bindHub()) {
      throw new Error('AppHost has not been started. Call start() first.')
    }
    await getHostContext().settings.patchReader(patch)
  }

  const resolvedColorScheme = computed(() => {
    if (!hasHostContext()) {
      return appearance.value.colorScheme === 'dark' ? 'dark' : 'light'
    }
    const context = getHostContext()
    return context.settings.getResolvedColorScheme(context.device.getOSThemeName())
  })

  return {
    appearance,
    tabs,
    reader,
    locale: computed(() => appearance.value.language),
    colorScheme: computed(() => appearance.value.colorScheme),
    isDarkTheme: computed(() => resolvedColorScheme.value === 'dark'),
    hideTabStrip: computed(() => tabs.value.hideTabStrip),
    fixedLeftContainer: computed(() => reader.value.fixedLeftContainer),
    fixedRightContainer: computed(() => reader.value.fixedRightContainer),
    showBottomBar: computed(() => reader.value.showBottomBar),
    patchAppearance,
    patchTabs,
    patchReader,
    setLocale,
    setColorScheme,
  }
})
