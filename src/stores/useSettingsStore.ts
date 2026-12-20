import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { IDevice } from '@foxycape/core/kernal'
import type { IAppSettings } from '@/settings'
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
  const resolvedColorScheme = ref<'dark' | 'light'>('light')

  const applySnapshot = (
    settings: IAppSettings,
    device?: Pick<IDevice, 'getOSThemeName'>,
  ) => {
    appearance.value = { ...settings.appearance }
    tabs.value = { ...settings.tabs }
    reader.value = { ...settings.reader }
    resolvedColorScheme.value = device
      ? settings.getResolvedColorScheme(device.getOSThemeName())
      : appearance.value.colorScheme === 'dark'
        ? 'dark'
        : 'light'
  }

  const patchAppearance = async (settings: IAppSettings, patch: AppearancePatch) => {
    await settings.patchAppearance(patch)
    appearance.value = { ...settings.appearance }
  }

  const setLocale = async (settings: IAppSettings, next: string) => {
    await patchAppearance(settings, { language: next })
  }

  const setColorScheme = async (settings: IAppSettings, colorScheme: ColorScheme) => {
    await patchAppearance(settings, { colorScheme })
  }

  const patchTabs = async (settings: IAppSettings, patch: TabsPatch) => {
    await settings.patchTabs(patch)
    tabs.value = { ...settings.tabs }
  }

  const patchReader = async (settings: IAppSettings, patch: ReaderChromePatch) => {
    await settings.patchReader(patch)
    reader.value = { ...settings.reader }
  }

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
    applySnapshot,
    patchAppearance,
    patchTabs,
    patchReader,
    setLocale,
    setColorScheme,
  }
})
