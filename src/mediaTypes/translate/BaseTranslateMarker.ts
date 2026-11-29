import type { ILogger } from '@foxycape/core/kernal'
import type { Mark } from '@/mark/Mark'
import type { ITranslateStorage } from '@/storage/ITranslateStorage'
import {
  findTranslateRecord,
  removeTranslateRecord,
  upsertTranslateRecord,
  type TranslateMark,
  type TranslateRecord,
} from '@/services/translator/TranslateMark'
import type { IAccount } from '@/account'
import type { ITranslateMarker, UpsertTranslateMarkerRecordInput } from './ITranslateMarker'

export abstract class BaseTranslateMarker implements ITranslateMarker {
  protected readonly cache = new Map<string, TranslateMark>()
  protected isInitialized = false

  constructor(
    protected readonly storage: ITranslateStorage,
    protected readonly account: IAccount,
    protected readonly logger: ILogger,
  ) {}

  protected abstract resolveSimpleId(): string

  protected get simpleId(): string {
    return this.resolveSimpleId()
  }

  abstract describeSelection(
    range: Range | null,
    text: string,
    existingMark?: Mark,
  ): Promise<TranslateMark | undefined>

  abstract goto(mark: TranslateMark): Promise<void>

  protected abstract emitDataChange(
    action: 'create' | 'update' | 'delete',
    items: TranslateMark[],
  ): void

  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return
    }
    if (!this.simpleId) {
      this.logger.warn('TranslateMarker initialize skipped: missing simpleId')
      return
    }
    await this.loadAllFromStorage()
    this.isInitialized = true
  }

  async dispose(): Promise<void> {
    this.cache.clear()
    this.isInitialized = false
  }

  async findRecord(
    markId: string,
    engine: string,
    languageCode: string,
  ): Promise<TranslateRecord | undefined> {
    if (!markId) {
      return undefined
    }
    await this.ensureReady()
    const mark = await this.getMark(markId)
    return findTranslateRecord(mark, engine, languageCode)
  }

  async upsertRecord(
    input: UpsertTranslateMarkerRecordInput,
  ): Promise<TranslateRecord | undefined> {
    const translatedText = input.translatedText.trim()
    if (!translatedText || !input.mark.markId || !input.mark.simpleId) {
      return undefined
    }
    await this.ensureReady()
    const ownerId = await this.account.getOwnerId()
    const stored =
      this.cache.get(input.mark.markId) ?? (await this.storage.get(ownerId, input.mark.markId))
    const existed = Boolean(stored)
    const mark = stored ?? input.mark
    mark.ownerId = ownerId
    const record = upsertTranslateRecord(mark, {
      engine: input.engine,
      language: input.language,
      translatedText,
    })
    this.cache.set(mark.markId, mark)
    await this.storage.put(ownerId, mark)
    this.emitDataChange(existed ? 'update' : 'create', [mark])
    return record
  }

  async getMark(markId: string): Promise<TranslateMark | undefined> {
    if (!markId) {
      return undefined
    }
    await this.ensureReady()
    const cached = this.cache.get(markId)
    if (cached) {
      return cached
    }
    const stored = await this.storage.get(await this.account.getOwnerId(), markId)
    if (stored) {
      this.cache.set(stored.markId, stored)
    }
    return stored
  }

  async getMarks(): Promise<TranslateMark[]> {
    await this.ensureReady()
    return Array.from(this.cache.values())
  }

  async deleteRecord(markId: string, recordId: string): Promise<void> {
    if (!markId || !recordId) {
      return
    }
    await this.ensureReady()
    const mark = await this.getMark(markId)
    if (!mark || !removeTranslateRecord(mark, recordId)) {
      return
    }
    if ((mark.results ?? []).length === 0) {
      await this.deleteMark(markId)
      return
    }
    this.cache.set(mark.markId, mark)
    await this.storage.put(await this.account.getOwnerId(), mark)
    this.emitDataChange('update', [mark])
  }

  async deleteMark(markId: string): Promise<void> {
    const mark = await this.removeStoredMark(markId)
    if (mark) {
      this.emitDataChange('delete', [mark])
    }
  }

  async deleteMarks(markIds: string[]): Promise<void> {
    const removed: TranslateMark[] = []
    for (const markId of markIds) {
      const mark = await this.removeStoredMark(markId)
      if (mark) {
        removed.push(mark)
      }
    }
    if (removed.length > 0) {
      this.emitDataChange('delete', removed)
    }
  }

  private async removeStoredMark(markId: string): Promise<TranslateMark | undefined> {
    if (!markId) {
      return undefined
    }
    await this.ensureReady()
    const mark = this.cache.get(markId)
    this.cache.delete(markId)
    await this.storage.delete(await this.account.getOwnerId(), markId)
    return mark
  }

  protected async ensureReady() {
    if (!this.isInitialized) {
      await this.initialize()
    }
  }

  protected resolveExistingOrCached = (
    mark: TranslateMark | undefined,
  ): TranslateMark | undefined => {
    if (!mark) {
      return undefined
    }
    return this.cache.get(mark.markId) ?? mark
  }

  private async loadAllFromStorage() {
    const all = await this.storage.listByResource(
      await this.account.getOwnerId(),
      this.simpleId,
    )
    this.cache.clear()
    for (const value of all) {
      if (value?.markId) {
        this.cache.set(value.markId, value)
      }
    }
  }
}
