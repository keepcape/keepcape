import type { Reader } from '@foxycape/core/kernal'
import type { IImage } from '@/image/IImage'
import type { IOwner } from '@/identity/IOwner'
import type { IMarkStorage } from '@/storage/IMarkStorage'
import type { IMarker } from './IMarker'
import type { ICollectedImage } from '@/image/ICollectedImage'

export type MarkerFactoryContext = {
  reader: Reader
  storage: IMarkStorage
  owner: IOwner
  resizeImage: IImage['resizeImage']
  collectedImage: ICollectedImage
}

export type MarkerFactory = (
  context: MarkerFactoryContext,
) => Promise<IMarker | null> | IMarker | null

const factories: MarkerFactory[] = []

export const registerMarkerFactory = (factory: MarkerFactory): void => {
  if (!factories.includes(factory)) {
    factories.push(factory)
  }
}

export const createMarker = async (
  context: MarkerFactoryContext,
): Promise<IMarker | null> => {
  for (const factory of factories) {
    const marker = await factory(context)
    if (marker) {
      return marker
    }
  }
  return null
}
