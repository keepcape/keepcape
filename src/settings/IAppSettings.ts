import type {
  AppearancePatch,
  AppearanceSettings,
  ReaderChromePatch,
  ReaderChromeSettings,
  SettingsChange,
  TabsPatch,
  TabsSettings,
} from './types'

export type SettingsHydrateOptions = {
  supportedLanguages?: string[]
}

export type IAppSettings = {
  appearance: AppearanceSettings
  tabs: TabsSettings
  reader: ReaderChromeSettings
  firstUsedAt?: number
  subscribe: (listener: (change: SettingsChange) => void) => () => void
  getResolvedColorScheme: (osTheme: 'light' | 'dark') => 'light' | 'dark'
  hydrate: (options?: SettingsHydrateOptions) => Promise<void>
  patchAppearance: (patch: AppearancePatch) => Promise<void>
  patchTabs: (patch: TabsPatch) => Promise<void>
  patchReader: (patch: ReaderChromePatch) => Promise<void>
}
