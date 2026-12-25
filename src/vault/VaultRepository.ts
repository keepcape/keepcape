import { VaultCrypto } from '@/crypto/vaultCrypto'
import type { ArgonParams, VaultMetaRecord, WrappedDekRecord } from '@/crypto/types'
import { defaultArgonParams } from '@/crypto/types'
import { importAesKey } from '@/crypto/aesGcm'
import { MAIN_SHELF_ID } from '@/bookshelf/types'
import {
  createLockVerifier,
  matchesVerifier,
  type LockVerifier,
} from '@/lock'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { HiddenShelfRecord, VaultDiskState } from './types'

export const VAULT_TABLE = 'vault'
const META_KEY = 'meta'
const DAILY_WRAP_KEY = 'daily-wrap'
const DAILY_PATTERN_KEY = 'daily-pattern'
const DAILY_SHELF_ID_KEY = 'daily-shelf-id'
const HIDDEN_SHELVES_KEY = 'hidden-shelves'

export class VaultRepository {
  private readonly crypto = new VaultCrypto()

  constructor(
    private readonly kv: IKVStorage,
    private readonly argonParams: ArgonParams = defaultArgonParams,
  ) {}

  load = async (): Promise<VaultDiskState> => ({
    meta: (await this.kv.get<VaultMetaRecord | undefined>(VAULT_TABLE, META_KEY)) ?? null,
    dailyWrap: (await this.kv.get<WrappedDekRecord | undefined>(VAULT_TABLE, DAILY_WRAP_KEY)) ?? null,
    dailyPattern: (await this.kv.get<LockVerifier | undefined>(VAULT_TABLE, DAILY_PATTERN_KEY)) ?? null,
    dailyShelfId: (await this.kv.get<string | undefined>(VAULT_TABLE, DAILY_SHELF_ID_KEY)) || MAIN_SHELF_ID,
    hiddenShelves: (await this.kv.get<HiddenShelfRecord[] | undefined>(VAULT_TABLE, HIDDEN_SHELVES_KEY)) ?? [],
  })

  createVault = async (password: string) => {
    const created = await this.crypto.createVault(password, this.argonParams)
    await this.kv.set(VAULT_TABLE, META_KEY, created.meta)
    return created
  }

  unlockWithPassword = async (password: string) => {
    const meta = await this.kv.get<VaultMetaRecord | undefined>(VAULT_TABLE, META_KEY)
    if (!meta) {
      throw new Error('VAULT_MISSING')
    }
    return this.crypto.unlock(password, meta)
  }

  changePassword = async (currentPassword: string, nextPassword: string) => {
    const unlocked = await this.unlockWithPassword(currentPassword)
    const meta = await this.crypto.sealDek(nextPassword, unlocked.dekBytes, this.argonParams)
    await this.kv.set(VAULT_TABLE, META_KEY, meta)
    unlocked.dekBytes.fill(0)
  }

  saveDailyPattern = async (pattern: string, masterBytes: Uint8Array) => {
    const dailyPattern = await createLockVerifier(pattern, this.argonParams)
    const dailyWrap = await this.crypto.wrapDek(pattern, masterBytes, this.argonParams)
    await this.kv.set(VAULT_TABLE, DAILY_PATTERN_KEY, dailyPattern)
    await this.kv.set(VAULT_TABLE, DAILY_WRAP_KEY, dailyWrap)
    await this.kv.set(VAULT_TABLE, DAILY_SHELF_ID_KEY, MAIN_SHELF_ID)
  }

  getDailyShelfId = async () => {
    const stored = await this.kv.get<string | undefined>(VAULT_TABLE, DAILY_SHELF_ID_KEY)
    if (stored) {
      return stored
    }
    await this.kv.set(VAULT_TABLE, DAILY_SHELF_ID_KEY, MAIN_SHELF_ID)
    return MAIN_SHELF_ID
  }

  unlockWithDailyPattern = async (pattern: string) => {
    const state = await this.load()
    if (!state.dailyWrap || !state.dailyPattern) {
      throw new Error('INVALID_PASSWORD')
    }
    if (!(await matchesVerifier(state.dailyPattern, pattern))) {
      throw new Error('INVALID_PASSWORD')
    }
    return this.crypto.unwrapDek(pattern, state.dailyWrap)
  }

  matchHiddenShelf = async (pattern: string) => {
    const shelves = (await this.load()).hiddenShelves
    for (const shelf of shelves) {
      if (await matchesVerifier(shelf.pattern, pattern)) {
        return shelf
      }
    }
    return undefined
  }

  unlockHiddenShelf = async (pattern: string, shelf: HiddenShelfRecord) =>
    this.crypto.unwrapDek(pattern, shelf.wrappedMaster)

  createHiddenShelf = async (pattern: string, masterBytes: Uint8Array) => {
    const state = await this.load()
    if (state.dailyPattern && (await matchesVerifier(state.dailyPattern, pattern))) {
      throw new Error('PATTERN_TAKEN')
    }
    for (const shelf of state.hiddenShelves) {
      if (await matchesVerifier(shelf.pattern, pattern)) {
        return shelf
      }
    }
    const record: HiddenShelfRecord = {
      id: crypto.randomUUID(),
      pattern: await createLockVerifier(pattern, this.argonParams),
      wrappedMaster: await this.crypto.wrapDek(pattern, masterBytes, this.argonParams),
    }
    await this.kv.set(VAULT_TABLE, HIDDEN_SHELVES_KEY, [...state.hiddenShelves, record])
    return record
  }

  importMaster = async (masterBytes: Uint8Array) => ({
    dek: await importAesKey(masterBytes),
    dekBytes: masterBytes,
  })
}
