import { afterEach, describe, expect, it } from 'vitest'
import { setHostContext } from '@/hostContext'
import { FLOW_FORMAT_KEY } from '@/mediaTypes/html/format/flowFormat'
import { FORMAT_SETTINGS_TABLE } from '@/storage/formatSettingsTable'
import type { IKVStorage } from '@/storage/IKVStorage'
import {
  applyStoredReaderTheme,
  DARK_THEME_NAME,
  DEFAULT_THEME_NAME,
  resolveReaderThemeName,
} from '@/theme'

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

describe('resolveReaderThemeName', () => {
  it('uses the stored theme when follow system is off', () => {
    expect(resolveReaderThemeName(false, 'blue', 'dark')).toBe('blue')
    expect(resolveReaderThemeName(false, 'unknown', 'dark')).toBe(DEFAULT_THEME_NAME)
  })

  it('prefers the app color scheme while follow is on and keeps the stored name unused', () => {
    expect(resolveReaderThemeName(true, 'blue', 'light')).toBe(DEFAULT_THEME_NAME)
    expect(resolveReaderThemeName(true, 'blue', 'dark')).toBe(DARK_THEME_NAME)
  })
})

describe('applyStoredReaderTheme', () => {
  afterEach(() => {
    setHostContext(undefined as never)
  })

  it('applies the shared appearance theme instead of leftover format themeName', async () => {
    const storage = new MemoryStorage()
    await storage.set(FORMAT_SETTINGS_TABLE, FLOW_FORMAT_KEY, { themeName: 'green' })
    setHostContext({
      settings: {
        appearance: {
          followSystemReaderTheme: false,
          readerThemeName: 'blue',
        },
        getResolvedColorScheme: () => 'dark',
      },
      device: { getOSThemeName: () => 'dark' },
    } as never)

    const reader = {
      loaded: false,
      disposed: false,
      options: { themeName: DEFAULT_THEME_NAME },
      services: { get: async () => undefined },
    }

    await applyStoredReaderTheme(reader as never, 'epub', storage, {
      settings: {
        appearance: {
          followSystemReaderTheme: false,
          readerThemeName: 'blue',
        },
        getResolvedColorScheme: () => 'dark',
      },
      device: { getOSThemeName: () => 'dark' },
    })
    expect(reader.options.themeName).toBe('blue')
  })

  it('follows the resolved app color scheme when follow is on', async () => {
    const storage = new MemoryStorage()
    setHostContext({
      settings: {
        appearance: {
          followSystemReaderTheme: true,
          readerThemeName: 'blue',
        },
        getResolvedColorScheme: () => 'dark',
      },
      device: { getOSThemeName: () => 'light' },
    } as never)

    const reader = {
      loaded: false,
      disposed: false,
      options: { themeName: DEFAULT_THEME_NAME },
      services: { get: async () => undefined },
    }

    await applyStoredReaderTheme(reader as never, 'epub', storage, {
      settings: {
        appearance: {
          followSystemReaderTheme: true,
          readerThemeName: 'blue',
        },
        getResolvedColorScheme: () => 'dark',
      },
      device: { getOSThemeName: () => 'light' },
    })
    expect(reader.options.themeName).toBe(DARK_THEME_NAME)
  })

  it('keeps the light reader theme when the app is light even if the OS is dark', async () => {
    const storage = new MemoryStorage()
    setHostContext({
      settings: {
        appearance: {
          followSystemReaderTheme: true,
          readerThemeName: 'blue',
        },
        getResolvedColorScheme: () => 'light',
      },
      device: { getOSThemeName: () => 'dark' },
    } as never)

    const reader = {
      loaded: false,
      disposed: false,
      options: { themeName: DEFAULT_THEME_NAME },
      services: { get: async () => undefined },
    }

    await applyStoredReaderTheme(reader as never, 'epub', storage, {
      settings: {
        appearance: {
          followSystemReaderTheme: true,
          readerThemeName: 'blue',
        },
        getResolvedColorScheme: () => 'light',
      },
      device: { getOSThemeName: () => 'dark' },
    })
    expect(reader.options.themeName).toBe(DEFAULT_THEME_NAME)
  })
})
