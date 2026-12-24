import { glossaryStorageKey, parseGlossarySyncKey } from '@/storage/glossarySyncKey'
import type { BookGlossary } from '@/fulltext-translate/glossary'
import type { IBookGlossaryStorage, StoredBookGlossary } from '@/storage/IBookGlossaryStorage'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { StorageOrigin } from '@/storage/IStorage'
import type { SyncMeta } from '@/storage/SyncMeta'
import { isProvisionalSimpleId } from '@/resource'
import { TableNames } from '@/storage/TableNames'
import {
  clearSyncingData,
  deleteChangePayload,
  emitTableChange,
  stampLocalSyncMeta,
  toStorageValue,
  type VueStorageOptions,
} from './vueStorageShared'

type LegacyGlossary = BookGlossary & SyncMeta

/**
 * Stamps sync metadata for glossary rows.
 * Legacy kv rows are copied into the entity table without a table event, then
 * removed through the inner kv store so the delete does not emit either.
 */
export class VueBookGlossaryStorage implements IBookGlossaryStorage {
  constructor(
    private readonly storage: IBookGlossaryStorage,
    private readonly rawKv: IKVStorage,
    private readonly kv: IKVStorage,
    private readonly options: VueStorageOptions = {},
  ) {}

  get = async (ownerId: string, simpleId: string, to: string): Promise<StoredBookGlossary | undefined> => {
    await this.adoptLegacy(ownerId)
    return this.storage.get(ownerId, simpleId, to)
  }

  save = async (ownerId: string, glossary: BookGlossary, from?: StorageOrigin) => {
    const payload = toStorageValue({ ...glossary }) as BookGlossary & SyncMeta
    let resolvedOwnerId = ownerId
    const key = glossaryStorageKey(glossary.simpleId, glossary.to)
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.owner)
      resolvedOwnerId = payload.ownerId ?? ownerId
      await clearSyncingData(this.kv, TableNames.BookGlossaryTableName, key)
    }
    await this.storage.save(resolvedOwnerId, payload, from)
    if (isProvisionalSimpleId(glossary.simpleId)) {
      return
    }
    emitTableChange(
      this.options.events,
      TableNames.BookGlossaryTableName,
      'set',
      { key, content: glossary },
      from,
    )
  }

  delete = async (ownerId: string, simpleId: string, to: string, from?: StorageOrigin) => {
    const existing = await this.storage.get(ownerId, simpleId, to)
    await this.storage.delete(ownerId, simpleId, to, from)
    await this.dropLegacy(glossaryStorageKey(simpleId, to))
    if (!existing || isProvisionalSimpleId(simpleId)) {
      return
    }
    emitTableChange(
      this.options.events,
      TableNames.BookGlossaryTableName,
      'delete',
      deleteChangePayload(glossaryStorageKey(simpleId, to), existing),
      from,
    )
  }

  deleteByResource = async (ownerId: string, simpleId: string, from?: StorageOrigin) => {
    const rows = await this.storage.listByResource(ownerId, simpleId)
    await this.storage.deleteByResource(ownerId, simpleId, from)
    await this.dropLegacyByResource(simpleId)
    if (from === 'server' || isProvisionalSimpleId(simpleId)) {
      return
    }
    for (const row of rows) {
      emitTableChange(
        this.options.events,
        TableNames.BookGlossaryTableName,
        'delete',
        deleteChangePayload(glossaryStorageKey(row.simpleId, row.to), row),
        from,
      )
    }
  }

  listByOwner = async (ownerId: string) => {
    await this.adoptLegacy(ownerId)
    return this.storage.listByOwner(ownerId)
  }

  listByResource = (ownerId: string, simpleId: string) => this.storage.listByResource(ownerId, simpleId)

  /**
   * Moves leftover kv glossaries into the entity table.
   * A kv row with no serverTime replaces a server copy, so unpushed local terms survive.
   * Every kv row is then removed, so a later delete cannot be written back.
   */
  private adoptLegacy = async (ownerId: string) => {
    const rows = await this.rawKv.getAll<LegacyGlossary>(TableNames.BookGlossaryTableName)
    if (!rows?.size) {
      return
    }
    for (const [key, legacy] of [...rows.entries()]) {
      const parsed = parseGlossarySyncKey(key)
      const simpleId = legacy?.simpleId?.trim() || parsed?.simpleId || ''
      const to = legacy?.to?.trim() || parsed?.to || ''
      if (!legacy || typeof legacy !== 'object' || !simpleId || !to) {
        await this.dropLegacy(key)
        continue
      }
      const current = await this.storage.get(ownerId, simpleId, to)
      if (this.shouldAdopt(current, legacy)) {
        await this.writeAdopted(ownerId, { ...legacy, simpleId, to })
      }
      await this.dropLegacy(key)
    }
  }

  private shouldAdopt = (current: StoredBookGlossary | undefined, legacy: LegacyGlossary) => {
    if (!current) {
      return true
    }
    if (legacy.serverTime) {
      return false
    }
    if (current.serverTime) {
      return true
    }
    return (legacy.revision ?? 0) > (current.revision ?? 0)
  }

  private writeAdopted = async (ownerId: string, glossary: LegacyGlossary) => {
    const payload = toStorageValue({ ...glossary }) as LegacyGlossary
    let resolvedOwnerId = glossary.ownerId || ownerId
    if (!glossary.serverTime) {
      await stampLocalSyncMeta(payload, this.options.owner)
      resolvedOwnerId = payload.ownerId ?? ownerId
      await clearSyncingData(
        this.kv,
        TableNames.BookGlossaryTableName,
        glossaryStorageKey(glossary.simpleId, glossary.to),
      )
    }
    await this.storage.save(resolvedOwnerId, payload)
  }

  private dropLegacy = async (key: string) => {
    await this.rawKv.delete(TableNames.BookGlossaryTableName, key)
  }

  private dropLegacyByResource = async (simpleId: string) => {
    const rows = await this.rawKv.getAll<unknown>(TableNames.BookGlossaryTableName)
    const prefix = `${simpleId}:`
    for (const key of [...rows.keys()]) {
      if (key.startsWith(prefix)) {
        await this.dropLegacy(key)
      }
    }
  }
}
