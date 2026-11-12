import { describe, expect, it } from 'vitest'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { HttpClientOptions, IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import {
  GOOGLE_FONTS_CACHE_TTL_MS,
  isGoogleFontsCacheFresh,
  type GoogleFontsCacheRecord,
} from '@/mediaTypes/html/font/fontStorage'
import {
  GOOGLE_FONTS_LIST_LIMIT,
  GOOGLE_FONTS_LIST_TIMEOUT_MS,
  GOOGLE_FONTS_PROXY_PATH,
  GOOGLE_FONT_SCRIPT_OPTIONS,
  createGoogleFont,
  listGoogleFonts,
  listGoogleFontsBySubsets,
  loadSelectedGoogleFontSubsets,
  localeToGoogleSubset,
  mergeGoogleFonts,
  normalizeGoogleFontSubsets,
  parseGoogleFontItems,
  saveSelectedGoogleFontSubsets,
} from '@/mediaTypes/html/font/googleFonts'
import { parseFontFamilyName } from '@/mediaTypes/html/font/parseFontFamilyName'
import { uniqueGlyphText } from '@/mediaTypes/html/font/uniqueGlyphText'

describe('uniqueGlyphText', () => {
  it('drops whitespace and duplicate glyphs', () => {
    expect(uniqueGlyphText('中中 文\n文aa')).toBe('中文a')
  })

  it('caps the subset length', () => {
    expect(uniqueGlyphText('abcdef', 3)).toBe('abc')
  })
})

describe('localeToGoogleSubset', () => {
  it('maps chinese locales to google subsets', () => {
    expect(localeToGoogleSubset('zh-cn')).toBe('chinese-simplified')
    expect(localeToGoogleSubset('zh-TW')).toBe('chinese-traditional')
    expect(localeToGoogleSubset('zh-hk')).toBe('chinese-hongkong')
  })

  it('maps additional preset locales from the script catalog', () => {
    expect(localeToGoogleSubset('vi-VN')).toBe('vietnamese')
    expect(localeToGoogleSubset('th')).toBe('thai')
    expect(localeToGoogleSubset('hi')).toBe('devanagari')
    expect(localeToGoogleSubset('hi-IN')).toBe('devanagari')
  })

  it('falls back to latin', () => {
    expect(localeToGoogleSubset('en-us')).toBe('latin')
    expect(localeToGoogleSubset('')).toBe('latin')
  })

  it('keeps locale mappings inside the preset catalog', () => {
    const ids = new Set(GOOGLE_FONT_SCRIPT_OPTIONS.map((option) => option.id))
    expect(ids.has(localeToGoogleSubset('zh-cn'))).toBe(true)
    expect(ids.has(localeToGoogleSubset('ja'))).toBe(true)
    expect(ids.has(localeToGoogleSubset('en'))).toBe(true)
  })

  it('keeps the list cap at 100', () => {
    expect(GOOGLE_FONTS_LIST_LIMIT).toBe(100)
  })
})

describe('normalizeGoogleFontSubsets', () => {
  it('drops unknowns and keeps order', () => {
    expect(normalizeGoogleFontSubsets(['japanese', 'latin', 'unknown', 'japanese'])).toEqual(['japanese', 'latin'])
  })

  it('falls back when empty', () => {
    expect(normalizeGoogleFontSubsets([])).toEqual(['latin'])
    expect(normalizeGoogleFontSubsets(['nope'], 'chinese-simplified')).toEqual(['chinese-simplified'])
  })
})

describe('mergeGoogleFonts', () => {
  it('dedupes by family and keeps first occurrence', () => {
    const first = createGoogleFont('Noto Sans', ['regular'])
    const second = createGoogleFont('Roboto', ['regular'])
    const duplicate = createGoogleFont('Noto Sans', ['700'])
    const merged = mergeGoogleFonts([[first, second], [duplicate]])
    expect(merged.map((font) => font.family)).toEqual(['Noto Sans', 'Roboto'])
    expect(merged[0]).toBe(first)
  })
})

describe('parseFontFamilyName', () => {
  it('reads the Windows family name from a minimal sfnt', () => {
    const family = 'TestFamily'
    const nameBytes = new Uint8Array(family.length * 2)
    for (let index = 0; index < family.length; index += 1) {
      const code = family.charCodeAt(index)
      nameBytes[index * 2] = (code >> 8) & 0xff
      nameBytes[index * 2 + 1] = code & 0xff
    }
    const nameTable = new Uint8Array(6 + 12 + nameBytes.length)
    const nameView = new DataView(nameTable.buffer)
    nameView.setUint16(0, 0)
    nameView.setUint16(2, 1)
    nameView.setUint16(4, 18)
    nameView.setUint16(6, 3)
    nameView.setUint16(8, 1)
    nameView.setUint16(10, 0x0409)
    nameView.setUint16(12, 1)
    nameView.setUint16(14, nameBytes.length)
    nameView.setUint16(16, 0)
    nameTable.set(nameBytes, 18)

    const buffer = new ArrayBuffer(28 + nameTable.length)
    const view = new DataView(buffer)
    view.setUint32(0, 0x00010000)
    view.setUint16(4, 1)
    view.setUint16(6, 16)
    view.setUint16(8, 1)
    view.setUint16(10, 0)
    view.setUint32(12, 0x6e616d65)
    view.setUint32(16, 0)
    view.setUint32(20, 28)
    view.setUint32(24, nameTable.length)
    new Uint8Array(buffer).set(nameTable, 28)

    expect(parseFontFamilyName(buffer)).toBe('TestFamily')
  })

  it('rejects woff signatures', () => {
    const buffer = new ArrayBuffer(12)
    const view = new DataView(buffer)
    view.setUint32(0, 0x774f4646)
    expect(parseFontFamilyName(buffer)).toBeUndefined()
  })
})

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

describe('selected google font subsets', () => {
  it('round-trips chosen scripts', async () => {
    const storage = new MemoryStorage()
    await saveSelectedGoogleFontSubsets(storage, ['japanese', 'korean'], 'chinese-simplified')
    await expect(loadSelectedGoogleFontSubsets(storage)).resolves.toEqual(['japanese', 'korean'])
  })

  it('drops unknown script ids', async () => {
    const storage = new MemoryStorage()
    await saveSelectedGoogleFontSubsets(storage, ['japanese', 'unknown', 'japanese'], 'latin')
    await expect(loadSelectedGoogleFontSubsets(storage)).resolves.toEqual(['japanese'])
  })

  it('returns an empty list when nothing is stored', async () => {
    const storage = new MemoryStorage()
    await expect(loadSelectedGoogleFontSubsets(storage)).resolves.toEqual([])
  })

  it('clears the record when the selection is only the interface language', async () => {
    const storage = new MemoryStorage()
    await saveSelectedGoogleFontSubsets(storage, ['japanese', 'latin'], 'chinese-simplified')
    await saveSelectedGoogleFontSubsets(storage, ['chinese-simplified'], 'chinese-simplified')
    await expect(loadSelectedGoogleFontSubsets(storage)).resolves.toEqual([])
  })
})

const createMockHttpClient = (handler: (url: string, options?: HttpClientOptions) => Promise<unknown>): IHttpClient => ({
  get: async (url, options) => handler(url, options),
  post: async () => ({}),
  getConfig: async (_urls, defaultValue) => defaultValue,
})

describe('google fonts cache', () => {
  it('treats a record within 7 days as fresh', () => {
    const record: GoogleFontsCacheRecord = { fetchedAt: 1_000, items: [{ family: 'Roboto' }] }
    expect(isGoogleFontsCacheFresh(record, 1_000 + GOOGLE_FONTS_CACHE_TTL_MS - 1)).toBe(true)
    expect(isGoogleFontsCacheFresh(record, 1_000 + GOOGLE_FONTS_CACHE_TTL_MS)).toBe(false)
  })

  it('reads family from either camelCase or PascalCase payloads', () => {
    expect(parseGoogleFontItems({ items: [{ family: 'Noto Sans', variants: ['regular'] }] })).toEqual([
      { family: 'Noto Sans', variants: ['regular'] },
    ])
    expect(parseGoogleFontItems({ Items: [{ Family: 'Roboto', Variants: ['400'] }] })).toEqual([
      { family: 'Roboto', variants: ['400'] },
    ])
  })

  it('uses a fresh local cache without requesting the network', async () => {
    const storage = new MemoryStorage()
    const now = Date.now()
    await storage.set('googleFonts', 'latin', {
      fetchedAt: now,
      items: [{ family: 'Cached Sans', variants: ['regular'] }],
    })
    const fonts = await listGoogleFonts(
      createMockHttpClient(async () => {
        throw new Error('should not fetch')
      }),
      'en-us',
      { storage, now },
    )
    expect(fonts).toHaveLength(1)
    expect(fonts[0].family).toBe('Cached Sans')
  })

  it('falls back to the proxy when Google times out, then writes local cache', async () => {
    const storage = new MemoryStorage()
    const urls: string[] = []
    const timeouts: Array<number | undefined> = []
    const fonts = await listGoogleFonts(
      createMockHttpClient(async (url, options) => {
        urls.push(url)
        timeouts.push(options?.timeout)
        if (url.includes('googleapis.com')) {
          throw new Error('timeout')
        }
        return {
          code: 200,
          data: { items: [{ family: 'Proxy Sans', variants: ['regular'] }] },
        }
      }),
      'zh-cn',
      { storage, proxyEndPoint: 'https://gw.example.com', now: Date.now() },
    )
    expect(urls[0]).toContain('googleapis.com')
    expect(urls[1]).toContain(GOOGLE_FONTS_PROXY_PATH)
    expect(urls[1]).toContain('subset=chinese-simplified')
    expect(timeouts[0]).toBe(GOOGLE_FONTS_LIST_TIMEOUT_MS)
    expect(fonts[0].family).toBe('Proxy Sans')
    const cached = await storage.get<GoogleFontsCacheRecord>('googleFonts', 'chinese-simplified')
    expect(cached.items[0].family).toBe('Proxy Sans')
    expect(typeof cached.fetchedAt).toBe('number')
  })

  it('refetches when the local cache is older than 7 days', async () => {
    const storage = new MemoryStorage()
    const now = Date.now()
    await storage.set('googleFonts', 'latin', {
      fetchedAt: now - GOOGLE_FONTS_CACHE_TTL_MS - 1,
      items: [{ family: 'Stale Sans' }],
    })
    const fonts = await listGoogleFonts(
      createMockHttpClient(async () => ({
        items: [{ family: 'Fresh Sans', variants: ['regular'] }],
      })),
      'en-us',
      { storage, now },
    )
    expect(fonts[0].family).toBe('Fresh Sans')
  })

  it('sends an empty google api key when host config is unavailable', async () => {
    const urls: string[] = []
    await listGoogleFonts(
      createMockHttpClient(async (url) => {
        urls.push(url)
        return { items: [{ family: 'Default Sans', variants: ['regular'] }] }
      }),
      'en-us',
    )
    expect(urls[0]).toContain('key=')
    expect(urls[0]).not.toContain('AIza')
  })

  it('fetches each selected subset and merges families', async () => {
    const urls: string[] = []
    const fonts = await listGoogleFontsBySubsets(
      createMockHttpClient(async (url) => {
        urls.push(url)
        if (url.includes('subset=chinese-simplified')) {
          return { items: [{ family: 'Noto Sans SC', variants: ['regular'] }] }
        }
        if (url.includes('subset=japanese')) {
          return {
            items: [
              { family: 'Noto Sans JP', variants: ['regular'] },
              { family: 'Noto Sans SC', variants: ['regular'] },
            ],
          }
        }
        return { items: [] }
      }),
      ['chinese-simplified', 'japanese'],
    )
    expect(urls.some((item) => item.includes('subset=chinese-simplified'))).toBe(true)
    expect(urls.some((item) => item.includes('subset=japanese'))).toBe(true)
    expect(fonts.map((font) => font.family)).toEqual(['Noto Sans SC', 'Noto Sans JP'])
  })
})
