import type { IKVStorage } from './IKVStorage'
import type { ReadingSessionRecord, ReadingSessionSpan } from '@/bookshelf/resumeHook/types'
import { shouldReplaceLastSession } from '@/bookshelf/resumeHook/sessionSpan'

export class ReadingSessionStore {
  private readonly storageKey = 'readingsession'

  constructor(private readonly storage: IKVStorage) {}

  async get(simpleId: string): Promise<ReadingSessionRecord | undefined> {
    const id = simpleId.trim()
    if (!id) {
      return undefined
    }
    try {
      return await this.storage.get<ReadingSessionRecord>(this.storageKey, id)
    } catch {
      return undefined
    }
  }

  async saveLastSession(simpleId: string, next: ReadingSessionSpan): Promise<boolean> {
    const id = simpleId.trim()
    if (!id || !shouldReplaceLastSession(next)) {
      return false
    }
    await this.storage.set(this.storageKey, id, { lastSession: next } satisfies ReadingSessionRecord)
    return true
  }
}
