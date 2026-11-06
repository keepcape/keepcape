import type { Table } from 'dexie'
import { omitEmpty } from '@/lib/stringFormatter'
import type { ExternalOpenOffer, IExternalOpenOfferStorage } from '../IExternalOpenOfferStorage'
import { formatOwnerId } from '../ownerQuery'

type ExternalOpenOfferTableSource = () => Table<ExternalOpenOffer, [string, string]> | undefined

/**
 * IndexedDB store for one-time shelf offers. Not registered for cloud sync.
 */
export class DexieExternalOpenOfferStorage implements IExternalOpenOfferStorage {
  constructor(private readonly getTable: ExternalOpenOfferTableSource) {}

  get = async (ownerId: string, simpleId: string): Promise<ExternalOpenOffer | undefined> => {
    const table = this.getTable()
    const id = omitEmpty(simpleId)
    if (!table || !id) {
      return undefined
    }
    return table.get([formatOwnerId(ownerId), id])
  }

  save = async (offer: ExternalOpenOffer): Promise<void> => {
    const table = this.getTable()
    const id = omitEmpty(offer.simpleId)
    if (!table || !id) {
      return
    }
    await table.put({
      ...offer,
      ownerId: formatOwnerId(offer.ownerId),
      simpleId: id,
    })
  }
}
