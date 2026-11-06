import type { IKVStorage } from './IKVStorage'
import type { ResumeHookText } from '@/bookshelf/resumeHook/types'

export class ResumeHookCacheStore {
  private readonly storageKey = 'resumehook'

  constructor(private readonly storage: IKVStorage) {}

  async get(simpleId: string): Promise<ResumeHookText | undefined> {
    const id = simpleId.trim()
    if (!id) {
      return undefined
    }
    try {
      return await this.storage.get<ResumeHookText>(this.storageKey, id)
    } catch {
      return undefined
    }
  }

  async save(simpleId: string, value: ResumeHookText): Promise<void> {
    const id = simpleId.trim()
    if (!id) {
      return
    }
    await this.storage.set(this.storageKey, id, value)
  }
}
