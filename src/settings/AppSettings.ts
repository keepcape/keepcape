import type { IKVStorage } from '@/storage/IKVStorage'
import { sanitizeThemeName } from '@/theme/theme-catalog'
import type { IAppSettings, SettingsHydrateOptions } from './IAppSettings'
import {
    APPEARANCE_DEFAULTS,
    APPEARANCE_FIELDS,
    appearanceFieldId,
    READER_DEFAULTS,
    READER_FIELDS,
    readerFieldId,
    FIRST_USED_AT_KEY,
    SETTINGS_TABLE,
    TABS_DEFAULTS,
    TABS_FIELDS,
    tabsFieldId,
    type AppearanceField,
    type AppearancePatch,
    type AppearanceSettings,
    type ColorScheme,
    type ReaderChromeField,
    type ReaderChromePatch,
    type ReaderChromeSettings,
    type SettingsChange,
    type TabsField,
    type TabsPatch,
    type TabsSettings,
} from './types'

export type { SettingsHydrateOptions } from './IAppSettings'

const COLOR_SCHEMES: readonly ColorScheme[] = ['light', 'dark', 'system']

export class AppSettings implements IAppSettings {
    appearance: AppearanceSettings = { ...APPEARANCE_DEFAULTS }
    tabs: TabsSettings = { ...TABS_DEFAULTS }
    reader: ReaderChromeSettings = { ...READER_DEFAULTS }
    firstUsedAt?: number

    private readonly listeners = new Set<(change: SettingsChange) => void>()

    constructor(private readonly storage: IKVStorage) {}

    subscribe = (listener: (change: SettingsChange) => void) => {
        this.listeners.add(listener)
        return () => {
            this.listeners.delete(listener)
        }
    }

    getResolvedColorScheme = (osTheme: 'light' | 'dark'): 'light' | 'dark' => {
        const scheme = this.appearance.colorScheme
        if (scheme === 'system') {
            return osTheme
        }
        return scheme
    }

    hydrate = async (options?: SettingsHydrateOptions) => {
        const stored = await this.storage.getAll(SETTINGS_TABLE)
        const next = { ...APPEARANCE_DEFAULTS }
        const supportedLanguages = options?.supportedLanguages ?? []

        next.language = this.sanitizeLanguage(stored.get(appearanceFieldId('language')), supportedLanguages)
        next.followUILanguage = this.sanitizeBoolean(
            stored.get(appearanceFieldId('followUILanguage')),
            APPEARANCE_DEFAULTS.followUILanguage,
        )
        next.colorScheme = this.sanitizeColorScheme(stored.get(appearanceFieldId('colorScheme')))
        next.enableWallPaper = this.sanitizeBoolean(
            stored.get(appearanceFieldId('enableWallPaper')),
            APPEARANCE_DEFAULTS.enableWallPaper,
        )
        next.enableColoredScrollbar = this.sanitizeBoolean(
            stored.get(appearanceFieldId('enableColoredScrollbar')),
            APPEARANCE_DEFAULTS.enableColoredScrollbar,
        )
        next.followSystemReaderTheme = this.sanitizeBoolean(
            stored.get(appearanceFieldId('followSystemReaderTheme')),
            APPEARANCE_DEFAULTS.followSystemReaderTheme,
        )
        next.readerThemeName = sanitizeThemeName(stored.get(appearanceFieldId('readerThemeName')))
        next.zoomFactor = this.sanitizeZoom(stored.get(appearanceFieldId('zoomFactor')))

        this.appearance = next
        this.tabs = {
            hideTabStrip: this.sanitizeBoolean(
                stored.get(tabsFieldId('hideTabStrip')),
                TABS_DEFAULTS.hideTabStrip,
            ),
        }
        const readerNext = { ...READER_DEFAULTS }
        for (const field of READER_FIELDS) {
            readerNext[field] = this.sanitizeBoolean(
                stored.get(readerFieldId(field)),
                READER_DEFAULTS[field],
            )
        }
        this.reader = readerNext
        await this.ensureFirstUsedAt(stored.get(FIRST_USED_AT_KEY))
    }

    private ensureFirstUsedAt = async (stored: unknown) => {
        const parsed = this.parseFirstUsedAt(stored)
        if (parsed != null) {
            this.firstUsedAt = parsed
            return
        }
        this.firstUsedAt = Date.now()
        await this.storage.set(SETTINGS_TABLE, FIRST_USED_AT_KEY, this.firstUsedAt)
    }

    private parseFirstUsedAt = (value: unknown) => {
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
            return value
        }
        if (value instanceof Date) {
            const time = value.getTime()
            return Number.isNaN(time) ? undefined : time
        }
        if (typeof value === 'string') {
            const time = new Date(value).getTime()
            return Number.isNaN(time) ? undefined : time
        }
        return undefined
    }

    patchAppearance = async (patch: AppearancePatch) => {
        const next: AppearanceSettings = {
            ...this.appearance,
            ...patch,
        }

        if ('language' in patch) {
            next.language = this.normalizeLanguage(patch.language)
        }
        if ('zoomFactor' in patch) {
            next.zoomFactor = this.sanitizeZoom(patch.zoomFactor)
        }
        if ('followUILanguage' in patch) {
            next.followUILanguage = this.sanitizeBoolean(
                patch.followUILanguage,
                this.appearance.followUILanguage,
            )
        }
        if ('colorScheme' in patch) {
            next.colorScheme = this.sanitizeColorScheme(patch.colorScheme)
        }
        if ('enableWallPaper' in patch) {
            next.enableWallPaper = this.sanitizeBoolean(
                patch.enableWallPaper,
                this.appearance.enableWallPaper,
            )
        }
        if ('enableColoredScrollbar' in patch) {
            next.enableColoredScrollbar = this.sanitizeBoolean(
                patch.enableColoredScrollbar,
                this.appearance.enableColoredScrollbar,
            )
        }
        if ('followSystemReaderTheme' in patch) {
            next.followSystemReaderTheme = this.sanitizeBoolean(
                patch.followSystemReaderTheme,
                this.appearance.followSystemReaderTheme,
            )
        }
        if ('readerThemeName' in patch) {
            next.readerThemeName = sanitizeThemeName(patch.readerThemeName)
        }

        const keys = APPEARANCE_FIELDS.filter((field) => this.appearance[field] !== next[field])
        if (keys.length === 0) {
            return
        }

        this.appearance = next
        await Promise.all(keys.map((field) => this.persistAppearanceField(field, next[field])))
        this.notify({ namespace: 'appearance', keys })
    }

    patchTabs = async (patch: TabsPatch) => {
        const next: TabsSettings = {
            ...this.tabs,
            ...patch,
        }

        if ('hideTabStrip' in patch) {
            next.hideTabStrip = this.sanitizeBoolean(patch.hideTabStrip, this.tabs.hideTabStrip)
        }

        const keys = TABS_FIELDS.filter((field) => this.tabs[field] !== next[field])
        if (keys.length === 0) {
            return
        }

        this.tabs = next
        await Promise.all(keys.map((field) => this.persistTabsField(field, next[field])))
        this.notify({ namespace: 'tabs', keys })
    }

    patchReader = async (patch: ReaderChromePatch) => {
        const next: ReaderChromeSettings = {
            ...this.reader,
            ...patch,
        }

        for (const field of READER_FIELDS) {
            if (field in patch) {
                next[field] = this.sanitizeBoolean(patch[field], this.reader[field])
            }
        }

        const keys = READER_FIELDS.filter((field) => this.reader[field] !== next[field])
        if (keys.length === 0) {
            return
        }

        this.reader = next
        await Promise.all(keys.map((field) => this.persistReaderField(field, next[field])))
        this.notify({ namespace: 'reader', keys })
    }

    private persistAppearanceField = async (
        field: AppearanceField,
        value: AppearanceSettings[AppearanceField],
    ) => {
        await this.persistLeaf(appearanceFieldId(field), value, APPEARANCE_DEFAULTS[field])
    }

    private persistTabsField = async (field: TabsField, value: TabsSettings[TabsField]) => {
        await this.persistLeaf(tabsFieldId(field), value, TABS_DEFAULTS[field])
    }

    private persistReaderField = async (
        field: ReaderChromeField,
        value: ReaderChromeSettings[ReaderChromeField],
    ) => {
        await this.persistLeaf(readerFieldId(field), value, READER_DEFAULTS[field])
    }

    private persistLeaf = async (id: string, value: unknown, defaultValue: unknown) => {
        if (value === defaultValue) {
            await this.storage.delete(SETTINGS_TABLE, id)
            return
        }
        await this.storage.set(SETTINGS_TABLE, id, value)
    }

    private notify = (change: SettingsChange) => {
        for (const listener of this.listeners) {
            listener(change)
        }
    }

    private normalizeLanguage = (value: unknown) => {
        if (typeof value !== 'string') {
            return ''
        }
        return value.trim().replace(/_/g, '-').toLowerCase()
    }

    private sanitizeLanguage = (value: unknown, supportedLanguages: string[]) => {
        const language = this.normalizeLanguage(value)
        if (!language) {
            return APPEARANCE_DEFAULTS.language
        }
        if (supportedLanguages.length === 0) {
            return language
        }
        const supported = supportedLanguages.map((item) => item.toLowerCase())
        return supported.includes(language) ? language : APPEARANCE_DEFAULTS.language
    }

    private sanitizeColorScheme = (value: unknown): ColorScheme => {
        if (typeof value === 'string' && COLOR_SCHEMES.includes(value as ColorScheme)) {
            return value as ColorScheme
        }
        return APPEARANCE_DEFAULTS.colorScheme
    }

    private sanitizeZoom = (value: unknown) => {
        if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
            return APPEARANCE_DEFAULTS.zoomFactor
        }
        return Math.min(value, 4)
    }

    private sanitizeBoolean = (value: unknown, fallback: boolean) => {
        return typeof value === 'boolean' ? value : fallback
    }
}
