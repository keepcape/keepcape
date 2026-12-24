import type { Reader } from '@foxycape/core/kernal'
import type { FulltextCompatContext } from '@/fulltext-api/compat'
import type { ICollectedImage } from '@/image/ICollectedImage'
import type { IOwner } from '@/identity/IOwner'
import type { IMarker } from '@/services/mark/IMarker'
import type { IReaderMarkerLookup } from '@/services/mark/IReaderMarkerLookup'
import type { ISearcher } from '@/services/search'
import type { ITranslateMarker } from '@/services/translator/ITranslateMarker'
import type { ITtsService } from '@/services/tts/ITtsService'
import type { ITextToSpeech } from '@/services/tts/ITextToSpeech'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { IMarkStorage } from '@/storage/IMarkStorage'
import type { ITranslateStorage } from '@/storage/ITranslateStorage'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'

export type ReaderChromePorts = {
  markStorage: IMarkStorage
  translateStorage: ITranslateStorage
  kv: IKVStorage
  owner: IOwner
  globalWorker: IGlobalWorker
  collectedImage: ICollectedImage
  tts: ITtsService
  markerLookup: IReaderMarkerLookup
}

export type ReaderChromeHandle = {
  attachMarker: (reader: Reader) => Promise<IMarker | null>
  attachTranslateMarker: (reader: Reader) => Promise<ITranslateMarker | null>
  attachSearcher: (
    reader: Reader,
    fulltext?: FulltextCompatContext,
  ) => Promise<ISearcher | null>
  getTts: () => Promise<ITextToSpeech>
  resetTts: () => Promise<void>
  clearMarker: (reader: Reader) => void
}

export const createReaderChrome = (
  _reader: Reader,
  ports: ReaderChromePorts,
): ReaderChromeHandle => ({
  attachMarker: async (reader) => {
    const renderer = reader.getRenderer()
    if (!renderer) {
      return null
    }
    const { createMarker } = await import('@/services/mark/createMarker')
    const created = await createMarker({
      reader,
      storage: ports.markStorage,
      owner: ports.owner,
      resizeImage: ports.globalWorker.resizeImage.bind(ports.globalWorker),
      collectedImage: ports.collectedImage,
    })
    if (!created) {
      return null
    }
    await created.initialize()
    ports.markerLookup.set(reader, created)
    return created
  },
  attachTranslateMarker: async (reader) => {
    const renderer = reader.getRenderer()
    if (!renderer) {
      return null
    }
    const { createTranslateMarker } = await import('@/services/translator/createTranslateMarker')
    const created = createTranslateMarker(reader, ports.translateStorage, ports.owner)
    if (!created) {
      return null
    }
    await created.initialize()
    return created
  },
  attachSearcher: async (reader, fulltext) => {
    const { createSearcher } = await import('@/services/search/createSearcher')
    return createSearcher(
      reader,
      { storage: ports.kv, globalWorker: ports.globalWorker },
      { fulltext },
    )
  },
  getTts: () => ports.tts.get(),
  resetTts: () => ports.tts.reset(),
  clearMarker: (reader) => {
    ports.markerLookup.set(reader, null)
  },
})
