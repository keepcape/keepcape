import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import type { DeletedItemRow } from '@/storage/IDeletedItemStorage'
import { WebStorage } from '@/storage/WebStorage'
import { TableNames } from '@/storage/TableNames'

let dbSeq = 0

const USER_A = 'user-a'
const USER_B = 'user-b'

const readRows = async (dbName: string): Promise<DeletedItemRow[]> => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(dbName)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
  try {
    return await new Promise<DeletedItemRow[]>((resolve, reject) => {
      const tx = db.transaction('deleted-items', 'readonly')
      const request = tx.objectStore('deleted-items').getAll()
      request.onerror = () => reject(request.error)
      request.onsuccess = () => resolve(request.result as DeletedItemRow[])
    })
  } finally {
    db.close()
  }
}

describe('DexieDeletedItemStorage', () => {
  const opened: WebStorage[] = []

  const create = () => {
    dbSeq += 1
    const instance = new WebStorage({ dbName: `deleted-item-storage-test-${dbSeq}` })
    opened.push(instance)
    return instance
  }

  afterEach(async () => {
    const instances = opened.splice(0)
    await Promise.all(instances.map(async (instance) => {
      try {
        await instance.dropDb()
      } catch {
        // ignore
      }
      try {
        await instance.dispose()
      } catch {
        // ignore
      }
    }))
  })

  it('stores one row per owner, table and key', async () => {
    const storage = create()
    await storage.deletedItem.add(USER_A, TableNames.MarksTableName, ['m1', 'm2'], 10)
    await storage.deletedItem.add(USER_B, TableNames.MarksTableName, ['m1'], 11)

    expect(await storage.deletedItem.listKeys(USER_A, TableNames.MarksTableName)).toEqual(['m1', 'm2'])
    expect(await storage.deletedItem.listKeys(USER_B, TableNames.MarksTableName)).toEqual(['m1'])
    expect(await storage.deletedItem.listTableNames(USER_A)).toEqual([TableNames.MarksTableName])
  })

  it('does not merge anonymous rows into a signed-in owner', async () => {
    const storage = create()
    await storage.deletedItem.add('', TableNames.MarksTableName, ['guest'], 10)
    await storage.deletedItem.add(USER_A, TableNames.ResourceTableName, ['book'], 11)

    expect(await storage.deletedItem.listKeys(USER_A, TableNames.MarksTableName)).toEqual([])
    expect(await storage.deletedItem.listKeys('', TableNames.MarksTableName)).toEqual(['guest'])
    expect(await storage.deletedItem.listTableNames(USER_A)).toEqual([TableNames.ResourceTableName])
  })

  it('removes only the requested keys', async () => {
    const storage = create()
    await storage.deletedItem.add(USER_A, TableNames.MarksTableName, ['m1', 'm2'], 10)
    await storage.deletedItem.remove(USER_A, TableNames.MarksTableName, ['m1'])

    expect(await storage.deletedItem.listKeys(USER_A, TableNames.MarksTableName)).toEqual(['m2'])
  })

  it('refreshes deletedAt when the same key is stored again', async () => {
    const storage = create()
    await storage.deletedItem.add(USER_A, TableNames.MarksTableName, ['m1', 'm2'], 100)
    await storage.deletedItem.add(USER_A, TableNames.MarksTableName, ['m1'], 200)

    const rows = await readRows(storage.dbName)
    expect(rows.find((row) => row.key === 'm1')?.deletedAt).toBe(200)
    expect(rows.find((row) => row.key === 'm2')?.deletedAt).toBe(100)
    expect(rows).toHaveLength(2)
  })
})
