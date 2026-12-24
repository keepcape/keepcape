import type { Table } from 'dexie'
import type { DeviceSignKeyRecord, IDeviceSignKeyStorage } from '../IDeviceSignKeyStorage'

type DeviceSignKeyTableSource = () => Table<DeviceSignKeyRecord, string> | undefined

export class DexieDeviceSignKeyStorage implements IDeviceSignKeyStorage {
  constructor(private readonly getTable: DeviceSignKeyTableSource) {}

  get = async (id: string): Promise<DeviceSignKeyRecord | undefined> => {
    const table = this.getTable()
    if (!table || !id) {
      return undefined
    }
    return table.get(id)
  }

  put = async (record: DeviceSignKeyRecord): Promise<void> => {
    const table = this.getTable()
    if (!table || !record?.id) {
      return
    }
    await table.put(record)
  }
}
