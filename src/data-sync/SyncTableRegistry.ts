import type { ISyncTableDriver } from './ISyncTableDriver'
import type { ISyncTableRegistry } from './ISyncTableRegistry'

export class SyncTableRegistry implements ISyncTableRegistry {
  private readonly tables = new Map<string, ISyncTableDriver>()

  constructor(drivers: readonly ISyncTableDriver[] = []) {
    for (const driver of drivers) {
      this.register(driver)
    }
  }

  register = (driver: ISyncTableDriver) => {
    this.tables.set(driver.name.toLowerCase(), driver)
  }

  unregister = (tableName: string) => {
    this.tables.delete(tableName.toLowerCase())
  }

  get = (tableName: string) => this.tables.get(tableName.toLowerCase())

  list = () => [...this.tables.values()]

  listNames = () => [...this.tables.keys()]
}
