import type { ISyncChannel, SyncChannelPullResult, SyncChannelPushResult } from './ISyncChannel'
import type { SyncRecordJson } from './syncRecordJson'

export type OfficialSyncChannelDeps = {
  pull: () => Promise<SyncRecordJson[]>
  pushTable: (tableName: string, records: SyncRecordJson[]) => Promise<void>
}

/** Official remote. JSON envelopes travel through the existing synchronizer protocol. */
export class OfficialSyncChannel implements ISyncChannel {
  readonly id = 'official'
  readonly kind = 'official' as const

  constructor(private readonly deps: OfficialSyncChannelDeps) {}

  pull = async (): Promise<SyncChannelPullResult> => ({
    records: await this.deps.pull(),
  })

  pushTable = async (tableName: string, records: SyncRecordJson[]): Promise<SyncChannelPushResult> => {
    await this.deps.pushTable(tableName, records)
    return { accepted: records }
  }
}
