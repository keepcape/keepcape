export type DeletedItemRow = {
  ownerId: string
  tableName: string
  key: string
  deletedAt: number
}

/**
 * Local tombstones for deletes that still need a cloud push.
 * Queries use the given owner only. Pre-login rows stay under empty ownerId
 * and are not merged into a signed-in owner.
 */
export type IDeletedItemStorage = {
  add: (ownerId: string, tableName: string, keys: string[], deletedAt: number) => Promise<void>
  remove: (ownerId: string, tableName: string, keys: string[]) => Promise<void>
  listKeys: (ownerId: string, tableName: string) => Promise<string[]>
  listTableNames: (ownerId: string) => Promise<string[]>
}
