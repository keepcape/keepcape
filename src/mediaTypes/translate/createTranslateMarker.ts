import type { Reader } from '@foxycape/core/kernal'
import type { IAccount } from '@/account'
import type { ITranslateStorage } from '@/storage/ITranslateStorage'
import type { ITranslateMarker } from './ITranslateMarker'

export type TranslateMarkerFactoryContext = {
  reader: Reader
  storage: ITranslateStorage
  account: IAccount
}

export type TranslateMarkerFactory = (
  context: TranslateMarkerFactoryContext,
) => ITranslateMarker | null

const factories: TranslateMarkerFactory[] = []

export const registerTranslateMarkerFactory = (factory: TranslateMarkerFactory): void => {
  if (!factories.includes(factory)) {
    factories.push(factory)
  }
}

export const createTranslateMarker = (
  reader: Reader,
  storage: ITranslateStorage,
  account: IAccount,
): ITranslateMarker | null => {
  const context: TranslateMarkerFactoryContext = { reader, storage, account }
  for (const factory of factories) {
    const marker = factory(context)
    if (marker) {
      return marker
    }
  }
  return null
}
