import type { Reader } from '@foxycape/core/kernal'
import type { MarkToolbarMedia } from './MarkToolbarMedia'

export type MarkToolbarMediaFactory = (reader: Reader) => MarkToolbarMedia | null

const factories: MarkToolbarMediaFactory[] = []

export const registerMarkToolbarMediaFactory = (factory: MarkToolbarMediaFactory): void => {
  if (!factories.includes(factory)) {
    factories.push(factory)
  }
}

export const createMarkToolbarMedia = (reader: Reader): MarkToolbarMedia | null => {
  for (const factory of factories) {
    const media = factory(reader)
    if (media) {
      return media
    }
  }
  return null
}
