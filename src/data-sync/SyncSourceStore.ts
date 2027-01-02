import type { IKVStorage } from '@/storage/IKVStorage'
import type { SyncSourceId } from './sync-source/types'

const SETTINGS_TABLE = 'data-sync-settings'
const SOURCE_KEY = 'source'
const resetKey = (ownerId: string) => `legacy-reset:${ownerId}`

const SOURCE_IDS: readonly SyncSourceId[] = [
  'official',
  'google-drive',
  'one-drive',
  'dropbox',
  'baidu',
  'aliyun-drive',
  'webdav',
]

export const asSyncSourceId = (value: unknown): SyncSourceId =>
  SOURCE_IDS.includes(value as SyncSourceId) ? (value as SyncSourceId) : 'official'

/** Device-local current sync source. Account storageBackend stays unchanged this round. */
export class SyncSourceStore {
  source: SyncSourceId = 'official'

  constructor(private readonly kv: IKVStorage) {}

  hydrate = async () => {
    this.source = asSyncSourceId(await this.kv.get(SETTINGS_TABLE, SOURCE_KEY))
  }

  setSource = async (source: SyncSourceId) => {
    this.source = source
    await this.kv.set(SETTINGS_TABLE, SOURCE_KEY, source, 'server')
  }

  hasResetLegacySync = async (ownerId: string) =>
    (await this.kv.get(SETTINGS_TABLE, resetKey(ownerId))) === true

  markLegacySyncReset = async (ownerId: string) => {
    await this.kv.set(SETTINGS_TABLE, resetKey(ownerId), true, 'server')
  }
}
