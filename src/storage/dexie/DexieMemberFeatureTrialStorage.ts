import type { Table } from 'dexie'
import type { IMemberFeatureTrialStorage, MemberFeatureTrialRow } from '../IMemberFeatureTrialStorage'

type MemberFeatureTrialTableSource = () => Table<MemberFeatureTrialRow, string> | undefined

export class DexieMemberFeatureTrialStorage implements IMemberFeatureTrialStorage {
  constructor(private readonly getTable: MemberFeatureTrialTableSource) {}

  get = async (featureName: string): Promise<MemberFeatureTrialRow | undefined> => {
    const table = this.getTable()
    const name = featureName.trim()
    if (!table || !name) {
      return undefined
    }
    return table.get(name)
  }

  put = async (row: MemberFeatureTrialRow): Promise<void> => {
    const table = this.getTable()
    const name = row.featureName.trim()
    if (!table || !name) {
      return
    }
    await table.put({
      featureName: name,
      startedAt: row.startedAt,
      lastUsedAt: row.lastUsedAt,
    })
  }

  list = async (): Promise<MemberFeatureTrialRow[]> => {
    const table = this.getTable()
    if (!table) {
      return []
    }
    return table.toArray()
  }
}
