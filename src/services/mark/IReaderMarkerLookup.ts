import type { Reader } from '@foxycape/core/kernal'
import type { IMarker } from './IMarker'

export type IReaderMarkerLookup = {
  get: (reader: Reader) => IMarker | undefined
  set: (reader: Reader, marker: IMarker | null) => void
}
