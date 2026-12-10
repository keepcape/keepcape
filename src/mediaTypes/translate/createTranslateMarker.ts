import type { Reader } from '@foxycape/core/kernal'
import type { IOwner } from '@/identity/IOwner'
import type { ITranslateStorage } from '@/storage/ITranslateStorage'
import type { ITranslateMarker } from './ITranslateMarker'

export type TranslateMarkerFactoryContext = {
  reader: Reader
  storage: ITranslateStorage
  owner: IOwner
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
  owner: IOwner,
): ITranslateMarker | null => {
  const context: TranslateMarkerFactoryContext = { reader, storage, owner }
  for (const factory of factories) {
    const marker = factory(context)
    if (marker) {
      return marker
    }
  }
  return null
}
