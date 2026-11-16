export const SETTINGS_TABLE = 'settings'

export const FIRST_USED_AT_KEY = 'firstUsedAt'

export type ColorScheme = 'light' | 'dark' | 'system'

export type AppearanceSettings = {
    language: string
    followUILanguage: boolean
    colorScheme: ColorScheme
    enableWallPaper: boolean
    enableColoredScrollbar: boolean
    followSystemReaderTheme: boolean
    readerThemeName: string
    zoomFactor: number
}

export type AppearanceField = keyof AppearanceSettings

export type AppearancePatch = Partial<AppearanceSettings>

export type TabsSettings = {
    hideTabStrip: boolean
}

export type TabsField = keyof TabsSettings

export type TabsPatch = Partial<TabsSettings>

export type ReaderChromeSettings = {
    fixedLeftContainer: boolean
    fixedRightContainer: boolean
    showBottomBar: boolean
    displayMarkPenInToolbar: boolean
    displayWavyInToolbar: boolean
    displayUnderlineInToolbar: boolean
    displayNoteInToolbar: boolean
    displayTtsInToolbar: boolean
    displayTranslateInToolbar: boolean
    displayExplainPassageInToolbar: boolean
    displayLookupWordInToolbar: boolean
    displayAiInToolbar: boolean
    exportAnnotationIcon: boolean
    exportAnnotationTime: boolean
    exportAnnotationLocation: boolean
}

export type ReaderChromeField = keyof ReaderChromeSettings

export type ReaderChromePatch = Partial<ReaderChromeSettings>

export type SettingsChange =
    | {
          namespace: 'appearance'
          keys: AppearanceField[]
      }
    | {
          namespace: 'tabs'
          keys: TabsField[]
      }
    | {
          namespace: 'reader'
          keys: ReaderChromeField[]
      }

export const APPEARANCE_DEFAULTS: AppearanceSettings = {
    language: '',
    followUILanguage: true,
    colorScheme: 'system',
    enableWallPaper: true,
    enableColoredScrollbar: true,
    followSystemReaderTheme: true,
    readerThemeName: 'default',
    zoomFactor: 1,
}

export const APPEARANCE_FIELDS = Object.keys(APPEARANCE_DEFAULTS) as AppearanceField[]

export const appearanceFieldId = (field: AppearanceField) => `appearance.${field}` as const

export const TABS_DEFAULTS: TabsSettings = {
    hideTabStrip: false,
}

export const TABS_FIELDS = Object.keys(TABS_DEFAULTS) as TabsField[]

export const tabsFieldId = (field: TabsField) => `tabs.${field}` as const

export const READER_DEFAULTS: ReaderChromeSettings = {
    fixedLeftContainer: false,
    fixedRightContainer: false,
    showBottomBar: true,
    displayMarkPenInToolbar: true,
    displayWavyInToolbar: false,
    displayUnderlineInToolbar: false,
    displayNoteInToolbar: false,
    displayTtsInToolbar: false,
    displayTranslateInToolbar: true,
    displayExplainPassageInToolbar: true,
    displayLookupWordInToolbar: true,
    displayAiInToolbar: true,
    exportAnnotationIcon: true,
    exportAnnotationTime: true,
    exportAnnotationLocation: true,
}

export const READER_FIELDS = Object.keys(READER_DEFAULTS) as ReaderChromeField[]

export const readerFieldId = (field: ReaderChromeField) => `reader.${field}` as const
