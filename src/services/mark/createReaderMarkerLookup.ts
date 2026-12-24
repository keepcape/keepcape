import type { Reader } from '@foxycape/core/kernal'
import type { IMarker } from './IMarker'
import type { IReaderMarkerLookup } from './IReaderMarkerLookup'

export const createReaderMarkerLookup = (): IReaderMarkerLookup => {
  const readerMarkers = new WeakMap<Reader, IMarker>()
  return {
    get: (reader) => readerMarkers.get(reader),
    set: (reader, marker) => {
      if (!marker) {
        readerMarkers.delete(reader)
        return
      }
      readerMarkers.set(reader, marker)
    },
  }
}
