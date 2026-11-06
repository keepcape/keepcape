import type { IKVStorage } from '@/storage/IKVStorage'
import {
  DEFAULT_KEYWORD_STORE_COUNT,
  SEARCH_KEYWORDS_TABLE,
  type KeywordDescriptor,
} from './types'

const sortByCreatedAtDesc = (items: KeywordDescriptor[]) =>
  [...items].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))

export const createKeywordHistory = (storage: IKVStorage, simpleId: string) => {
  const readAll = async (): Promise<KeywordDescriptor[]> => {
    if (!simpleId) {
      return []
    }
    const stored = await storage.get<KeywordDescriptor[]>(SEARCH_KEYWORDS_TABLE, simpleId)
    return Array.isArray(stored) ? stored : []
  }

  const writeAll = async (items: KeywordDescriptor[]) => {
    if (!simpleId) {
      return
    }
    await storage.set(SEARCH_KEYWORDS_TABLE, simpleId, items)
  }

  const saveKeyword = async (keyword: string, resultCount?: number) => {
    const trimmed = keyword.trim()
    if (!trimmed || resultCount === 0) {
      return
    }
    const items = await readAll()
    const existingIndex = items.findIndex((item) => item.keyword === trimmed)
    const previous = existingIndex >= 0 ? items.splice(existingIndex, 1)[0] : undefined
    items.push({
      keyword: trimmed,
      resultCount: resultCount ?? previous?.resultCount,
      createdAt: Date.now(),
    })
    await writeAll(items)
  }

  const getSearchKeywords = async (): Promise<KeywordDescriptor[]> => {
    const items = sortByCreatedAtDesc(await readAll())
    if (items.length <= DEFAULT_KEYWORD_STORE_COUNT) {
      return items
    }
    const trimmed = items.slice(0, DEFAULT_KEYWORD_STORE_COUNT)
    await writeAll(trimmed)
    return trimmed
  }

  const removeSearchKeyword = async (keyword: string) => {
    const items = await readAll()
    const next = items.filter((item) => item.keyword !== keyword)
    if (next.length === items.length) {
      return
    }
    await writeAll(next)
  }

  return {
    saveKeyword,
    getSearchKeywords,
    removeSearchKeyword,
  }
}
