import type { IAccount } from '@/account'
import type { IDeletedItemStorage } from '@/storage/IDeletedItemStorage'
import { formatOwnerId } from '@/storage/ownerQuery'

export type DeletedDataStorageDeps = {
  deletedItems: IDeletedItemStorage
  account: IAccount
}

const tableLockKey = (tableName: string) => tableName.toLowerCase()

const normalizeKeys = (keys: string[]) => [
  ...new Set(keys.map((key) => String(key)).filter((key) => key.length > 0 && key !== 'undefined')),
]

/**
 * Tombstones local deletes until a successful push reports them.
 * Appends and removals for one table run one at a time, so a push cannot
 * drop a key that was added while that push was in flight.
 */
export class DeletedDataStorage {
  private readonly tails = new Map<string, Promise<void>>()

  constructor(private readonly deps: DeletedDataStorageDeps) {}

  listTableNames = async () => {
    const ownerId = formatOwnerId(await this.deps.account.getOwnerId())
    return this.deps.deletedItems.listTableNames(ownerId)
  }

  listKeys = async (tableName: string) => {
    const ownerId = formatOwnerId(await this.deps.account.getOwnerId())
    return this.deps.deletedItems.listKeys(ownerId, tableName)
  }

  setItems = async (tableName: string, keys: string[]) => {
    const nextKeys = normalizeKeys(keys)
    if (!nextKeys.length) {
      return
    }
    await this.enqueue(tableName, async () => {
      const ownerId = formatOwnerId(await this.deps.account.getOwnerId())
      await this.deps.deletedItems.add(ownerId, tableName, nextKeys, Date.now())
    })
  }

  deleteItems = async (tableName: string, keys: string[]) => {
    const removeKeys = normalizeKeys(keys)
    if (!removeKeys.length) {
      return
    }
    await this.enqueue(tableName, async () => {
      const ownerId = formatOwnerId(await this.deps.account.getOwnerId())
      await this.deps.deletedItems.remove(ownerId, tableName, removeKeys)
    })
  }

  private enqueue = (tableName: string, task: () => Promise<void>) => {
    const lockKey = tableLockKey(tableName)
    const previous = this.tails.get(lockKey) ?? Promise.resolve()
    const next = previous.then(task, task)
    const settled = next.then(
      () => undefined,
      () => undefined,
    )
    this.tails.set(lockKey, settled)
    return next
  }
}
