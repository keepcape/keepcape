import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { IKVStorage } from '@/storage/IKVStorage'
import { describe, expect, it } from 'vitest'
import {
  APPEARANCE_DEFAULTS,
  appearanceFieldId,
  SETTINGS_TABLE,
  AppSettings,
  FIRST_USED_AT_KEY,
  readerFieldId,
  tabsFieldId,
} from '@/settings'

class MemoryStorage implements IKVStorage {
  private readonly tables = new Map<string, Map<string, unknown>>()

  get dbName() {
    return 'memory'
  }

  private table(name: string) {
    let current = this.tables.get(name)
    if (!current) {
      current = new Map()
      this.tables.set(name, current)
    }
    return current
  }

  async get<T>(tableName: string, key: string) {
    return this.table(tableName).get(key) as T
  }

  async find<T>() {
    return undefined as T
  }

  async filter<T>() {
    return [] as T[]
  }

  async getAll<T>(tableName: string) {
    return new Map(this.table(tableName)) as Map<string, T>
  }

  async set<T>(tableName: string, key: string, content: T) {
    this.table(tableName).set(key, content)
  }

  async count(tableName: string) {
    return this.table(tableName).size
  }

  async delete(tableName: string, key: string) {
    this.table(tableName).delete(key)
  }

  async dropDb() {
    this.tables.clear()
  }

  async dropTable(tableName: string) {
    this.tables.delete(tableName)
  }

  async getTableNames() {
    return [...this.tables.keys()]
  }

  async dispose() {}
}

describe('AppSettings', () => {
  it('hydrates appearance leaves from colorScheme', async () => {
    const storage = new MemoryStorage()
    await storage.set(SETTINGS_TABLE, appearanceFieldId('colorScheme'), 'system')
    await storage.set(SETTINGS_TABLE, appearanceFieldId('language'), 'zh_CN')
    await storage.set(SETTINGS_TABLE, appearanceFieldId('zoomFactor'), 1.25)

    const settings = new AppSettings(storage)
    await settings.hydrate({ supportedLanguages: ['zh-cn', 'en-us'] })

    expect(settings.appearance.colorScheme).toBe('system')
    expect(settings.appearance.language).toBe('zh-cn')
    expect(settings.appearance.zoomFactor).toBe(1.25)
    expect(settings.appearance.followSystemReaderTheme).toBe(true)
    expect(settings.appearance.readerThemeName).toBe('default')
    expect(settings.getResolvedColorScheme('dark')).toBe('dark')
    expect(settings.getResolvedColorScheme('light')).toBe('light')
  })

  it('hydrates and persists the shared reader theme fields', async () => {
    const storage = new MemoryStorage()
    await storage.set(SETTINGS_TABLE, appearanceFieldId('followSystemReaderTheme'), false)
    await storage.set(SETTINGS_TABLE, appearanceFieldId('readerThemeName'), 'blue')

    const settings = new AppSettings(storage)
    await settings.hydrate()

    expect(settings.appearance.followSystemReaderTheme).toBe(false)
    expect(settings.appearance.readerThemeName).toBe('blue')

    await settings.patchAppearance({ followSystemReaderTheme: true, readerThemeName: 'unknown' })
    expect(settings.appearance.followSystemReaderTheme).toBe(true)
    expect(settings.appearance.readerThemeName).toBe('default')
    expect(await storage.get(SETTINGS_TABLE, appearanceFieldId('followSystemReaderTheme'))).toBeUndefined()
    expect(await storage.get(SETTINGS_TABLE, appearanceFieldId('readerThemeName'))).toBeUndefined()

    await settings.patchAppearance({ readerThemeName: 'dark' })
    expect(settings.appearance.readerThemeName).toBe('dark')
    expect(await storage.get(SETTINGS_TABLE, appearanceFieldId('readerThemeName'))).toBe('dark')

    await settings.patchAppearance({ followSystemReaderTheme: false })
    expect(settings.appearance.followSystemReaderTheme).toBe(false)
    expect(await storage.get(SETTINGS_TABLE, appearanceFieldId('followSystemReaderTheme'))).toBe(false)
  })

  it('persists only changed leaves and deletes keys that return to defaults', async () => {
    const storage = new MemoryStorage()
    const settings = new AppSettings(storage)
    await settings.hydrate()

    const writes: string[] = []
    const originalSet = storage.set.bind(storage)
    storage.set = async (tableName, key, content) => {
      writes.push(key)
      return originalSet(tableName, key, content)
    }

    await settings.patchAppearance({ colorScheme: 'dark', enableWallPaper: false, zoomFactor: 1 })

    expect(writes).toEqual([
      appearanceFieldId('colorScheme'),
      appearanceFieldId('enableWallPaper'),
    ])
    expect(await storage.get(SETTINGS_TABLE, appearanceFieldId('colorScheme'))).toBe('dark')
    expect(await storage.get(SETTINGS_TABLE, appearanceFieldId('enableWallPaper'))).toBe(false)
    expect(await storage.get(SETTINGS_TABLE, appearanceFieldId('zoomFactor'))).toBeUndefined()

    await settings.patchAppearance({ colorScheme: 'light' })
    expect(await storage.get(SETTINGS_TABLE, appearanceFieldId('colorScheme'))).toBe('light')
    expect(settings.appearance.colorScheme).toBe('light')

    await settings.patchAppearance({ colorScheme: 'system' })
    expect(await storage.get(SETTINGS_TABLE, appearanceFieldId('colorScheme'))).toBeUndefined()
    expect(settings.appearance.colorScheme).toBe(APPEARANCE_DEFAULTS.colorScheme)
  })

  it('ignores unsupported languages without writing them back', async () => {
    const storage = new MemoryStorage()
    await storage.set(SETTINGS_TABLE, appearanceFieldId('language'), 'fr-fr')

    const settings = new AppSettings(storage)
    await settings.hydrate({ supportedLanguages: ['zh-cn', 'en-us'] })

    expect(settings.appearance.language).toBe('')
    expect(await storage.get(SETTINGS_TABLE, appearanceFieldId('language'))).toBe('fr-fr')
  })

  it('hydrates and persists tabs settings independently from appearance', async () => {
    const storage = new MemoryStorage()
    await storage.set(SETTINGS_TABLE, tabsFieldId('hideTabStrip'), true)

    const settings = new AppSettings(storage)
    await settings.hydrate()

    expect(settings.tabs.hideTabStrip).toBe(true)

    await settings.patchTabs({ hideTabStrip: false })
    expect(await storage.get(SETTINGS_TABLE, tabsFieldId('hideTabStrip'))).toBeUndefined()
  })

  it('hydrates and persists reader chrome pin settings independently', async () => {
    const storage = new MemoryStorage()
    await storage.set(SETTINGS_TABLE, readerFieldId('fixedLeftContainer'), true)
    await storage.set(SETTINGS_TABLE, readerFieldId('showBottomBar'), false)

    const settings = new AppSettings(storage)
    await settings.hydrate()

    expect(settings.reader.fixedLeftContainer).toBe(true)
    expect(settings.reader.fixedRightContainer).toBe(false)
    expect(settings.reader.showBottomBar).toBe(false)
    expect(settings.reader.displayTtsInToolbar).toBe(false)
    expect(settings.reader.displayMarkPenInToolbar).toBe(true)
    expect(settings.reader.displayWavyInToolbar).toBe(true)
    expect(settings.reader.displayUnderlineInToolbar).toBe(false)
    expect(settings.reader.displayNoteInToolbar).toBe(false)
    expect(settings.reader.displayExplainPassageInToolbar).toBe(true)
    expect(settings.reader.displayLookupWordInToolbar).toBe(true)
    expect(settings.reader.displayAiInToolbar).toBe(false)

    await settings.patchReader({ fixedRightContainer: true })
    expect(await storage.get(SETTINGS_TABLE, readerFieldId('fixedRightContainer'))).toBe(true)

    await settings.patchReader({ fixedLeftContainer: false })
    expect(await storage.get(SETTINGS_TABLE, readerFieldId('fixedLeftContainer'))).toBeUndefined()
    expect(settings.reader.fixedLeftContainer).toBe(false)

    await settings.patchReader({ showBottomBar: true })
    expect(await storage.get(SETTINGS_TABLE, readerFieldId('showBottomBar'))).toBeUndefined()
    expect(settings.reader.showBottomBar).toBe(true)
  })

  it('records firstUsedAt on the first hydrate and keeps the original stamp', async () => {
    const storage = new MemoryStorage()
    const first = new AppSettings(storage)
    await first.hydrate()

    const stamped = first.firstUsedAt
    expect(typeof stamped).toBe('number')
    expect(stamped).toBeGreaterThan(0)
    expect(await storage.get(SETTINGS_TABLE, FIRST_USED_AT_KEY)).toBe(stamped)

    await storage.set(SETTINGS_TABLE, FIRST_USED_AT_KEY, 1_234)
    const second = new AppSettings(storage)
    await second.hydrate()
    expect(second.firstUsedAt).toBe(1_234)
  })

  it('keeps AppSettings free of vue', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/settings/AppSettings.ts'), 'utf8')
    expect(source).not.toMatch(/from ['"]vue['"]/)
    expect(source).not.toMatch(/from ['"]pinia['"]/)
  })
})
