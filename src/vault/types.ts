import type { ArgonParams, VaultMetaRecord, WrappedDekRecord } from '@/crypto/types'
import type { LockVerifier } from '@/lock'

export type HiddenShelfRecord = {
  id: string
  pattern: LockVerifier
  wrappedMaster: WrappedDekRecord
}

export type VaultDiskState = {
  meta: VaultMetaRecord | null
  dailyWrap: WrappedDekRecord | null
  dailyPattern: LockVerifier | null
  dailyShelfId: string
  hiddenShelves: HiddenShelfRecord[]
}

export type { ArgonParams, VaultMetaRecord, WrappedDekRecord }
