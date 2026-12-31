import type { ISyncTableDriver } from './ISyncTableDriver'

export type ISyncTableRegistry = {
  register: (driver: ISyncTableDriver) => void
  unregister: (tableName: string) => void
  get: (tableName: string) => ISyncTableDriver | undefined
  list: () => ISyncTableDriver[]
  listNames: () => string[]
}
