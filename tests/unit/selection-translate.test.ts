import { Language } from '@foxycape/core/kernal'
import { describe, expect, it, vi } from 'vitest'
import type { IKVStorage } from '@/storage/IKVStorage'
import {
  EdgeMTPlatformName,
  AiPlatformName,
  loadSelectionTranslatePrefs,
  normalizeSourceText,
  executeSelectionTranslate,
  type ITranslator,
  type SelectionTranslateDeps,
} from '@/services/translator'

class MemoryKVStorage implements IKVStorage {
  private readonly tables = new Map<string, Map<string, unknown>>()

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

  async dropTable(tableName: string) {
    this.tables.delete(tableName)
  }

  async getTableNames() {
    return [...this.tables.keys()]
  }
}

const english = new Language('en', 'English', 'English', 'ltr')
const chinese = new Language('zh-Hans', 'Chinese Simplified', '简体中文', 'ltr')

const createDeps = (translate?: ITranslator['translate']) => {
  const kv = new MemoryKVStorage()
  const translateMock = vi.fn(
    translate ??
      (async (_to: string, texts: string[]) => ({
        outputs: [{ translatedContent: `tr:${texts[0]}`, characterCount: texts[0]?.length ?? 0 }],
      })),
  )
  const getTranslator = vi.fn(async () => {
    return {
      type: EdgeMTPlatformName,
      initialize: async () => {},
      translateTo: async () => ({ outputs: [] }),
      translate: translateMock,
      getLanguages: async () => [english, chinese],
      getLanguage: async (code: string) =>
        [english, chinese].find((item) => item.code === code) ?? english,
    } as unknown as ITranslator
  })
  const getInuseModel = vi.fn(async () => ({ platformId: 'p1', model: 'm1' }))
  const deps: SelectionTranslateDeps = {
    kv,
    getTranslator,
    getUiLanguage: () => 'en',
    getInuseModel,
  }
  return { deps, kv, translateMock, getTranslator, getInuseModel }
}

describe('normalizeSourceText', () => {
  it('collapses consecutive whitespace lines', () => {
    expect(normalizeSourceText('  a\n\n\tb  ')).toBe('a\r\nb')
  })
})

describe('loadSelectionTranslatePrefs', () => {
  it('defaults to EdgeMT and the UI language', async () => {
    const { deps } = createDeps()
    const prefs = await loadSelectionTranslatePrefs(deps)
    expect(prefs.type).toBe(EdgeMTPlatformName)
    expect(prefs.targetLanguage).toBe('en')
    expect(prefs.quality).toBe('medium')
  })
})

describe('executeSelectionTranslate', () => {
  it('does not call the translator for empty text', async () => {
    const { deps, translateMock, getTranslator } = createDeps()
    const result = await executeSelectionTranslate(
      { sourceText: '  \n\t  ', type: EdgeMTPlatformName, targetLanguage: 'en' },
      deps,
    )
    expect(result.translatedText).toBe('')
    expect(getTranslator).not.toHaveBeenCalled()
    expect(translateMock).not.toHaveBeenCalled()
  })

  it('calls the translator on each request without a kv cache', async () => {
    const { deps, translateMock } = createDeps()
    const input = {
      sourceText: 'Hello',
      type: EdgeMTPlatformName,
      targetLanguage: 'zh-Hans',
    }
    const first = await executeSelectionTranslate(input, deps)
    const second = await executeSelectionTranslate(input, deps)
    expect(first.translatedText).toBe('tr:Hello')
    expect(second.translatedText).toBe('tr:Hello')
    expect(translateMock).toHaveBeenCalledTimes(2)
  })

  it('forwards translationHint and quality without mutating the caller options', async () => {
    const { deps, translateMock } = createDeps()
    const options = { translationHint: 'literary tone', quality: 'high' as const }
    await executeSelectionTranslate(
      {
        sourceText: 'Hello',
        type: AiPlatformName,
        targetLanguage: 'zh-Hans',
        options,
      },
      deps,
    )
    expect(options).toEqual({ translationHint: 'literary tone', quality: 'high' })
    expect(translateMock.mock.calls[0][2]).toMatchObject({
      type: AiPlatformName,
      platformId: 'p1',
      model: 'm1',
      translationHint: 'literary tone',
      quality: 'high',
    })
  })

  it('passes in-use platformId and model when using AI', async () => {
    const { deps, translateMock, getInuseModel } = createDeps()
    await executeSelectionTranslate(
      { sourceText: 'Hello', type: AiPlatformName, targetLanguage: 'zh-Hans' },
      deps,
    )
    expect(getInuseModel).toHaveBeenCalledOnce()
    expect(translateMock.mock.calls[0][0]).toBe('zh-Hans')
    expect(translateMock.mock.calls[0][1]).toEqual(['Hello'])
    expect(translateMock.mock.calls[0][2]).toMatchObject({
      type: AiPlatformName,
      platformId: 'p1',
      model: 'm1',
    })
  })

  it('does not persist prefs or other kv tables when the request is aborted', async () => {
    const abortController = new AbortController()
    abortController.abort()
    const { deps, kv, translateMock } = createDeps(
      async (_to, _texts, _options, _progress, abort) => {
        if (abort?.signal.aborted) {
          const error = new Error('Aborted')
          error.name = 'AbortError'
          throw error
        }
        return {
          outputs: [{ translatedContent: 'nope', characterCount: 4 }],
        }
      },
    )
    await expect(
      executeSelectionTranslate(
        {
          sourceText: 'Hello',
          type: EdgeMTPlatformName,
          targetLanguage: 'en',
          abortController,
        },
        deps,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(translateMock).toHaveBeenCalledOnce()
    expect(await kv.getTableNames()).toEqual([])
  })
})
