import type { IKVStorage } from '@/storage/IKVStorage'
import { describe, expect, it } from 'vitest'
import { AI_PREFS_KEY, AI_PREFS_TABLE, loadAiChatPrefs, saveAiChatPrefs } from '@/ai/chat/aiPrefs'

class MemoryStorage implements IKVStorage {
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
    return (this.table(tableName).get(key) ?? null) as T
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

describe('aiPrefs', () => {
  it('falls back when nothing is stored', async () => {
    const kv = new MemoryStorage()
    const prefs = await loadAiChatPrefs(kv, 'zh-cn')
    expect(prefs.responseLanguage).toBe('zh-cn')
  })

  it('persists the selected reply language', async () => {
    const kv = new MemoryStorage()
    await saveAiChatPrefs(kv, { responseLanguage: 'ja' })
    const stored = await kv.get<{ responseLanguage: string }>(AI_PREFS_TABLE, AI_PREFS_KEY)
    expect(stored?.responseLanguage).toBe('ja')
    const prefs = await loadAiChatPrefs(kv, 'en')
    expect(prefs.responseLanguage).toBe('ja')
  })
})
