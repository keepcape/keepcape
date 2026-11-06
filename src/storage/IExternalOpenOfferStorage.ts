export type ExternalOpenOffer = {
  ownerId: string
  simpleId: string
  addedToShelf: boolean
  updatedAt: number
}

/** Local record of whether an externally opened book was offered a shelf place. */
export type IExternalOpenOfferStorage = {
  get: (ownerId: string, simpleId: string) => Promise<ExternalOpenOffer | undefined>
  save: (offer: ExternalOpenOffer) => Promise<void>
}
