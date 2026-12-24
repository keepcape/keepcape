import type { IDevice, IEventEmitter, ILocale } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { DomNotifier } from '@/notifier/DomNotifier'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { ITextToSpeech } from './ITextToSpeech'
import type { ITtsService } from './ITtsService'
import { OnlineTtsPlayer } from './players/OnlineTtsPlayer'
import { EdgeTtsAudioProvider } from './providers/audio/EdgeTtsAudioProvider'
import { TextToSpeech } from './TextToSpeech'

export type TtsCreatePorts = {
  createTts?: () => Promise<ITextToSpeech>
  storage: { kv: IKVStorage }
  apiClient: { httpClient: IHttpClient }
  device: IDevice
  events: IEventEmitter
  locale: ILocale
}

export const createTts = async (ports: TtsCreatePorts): Promise<ITextToSpeech> => {
  if (ports.createTts) {
    return ports.createTts()
  }
  const edge = new EdgeTtsAudioProvider(ports.storage.kv, ports.apiClient.httpClient, ports.device)
  if (!(await edge.initialize())) {
    throw new Error('Edge TTS is not available')
  }
  const player = new OnlineTtsPlayer()
  const notifier = new DomNotifier()
  return new TextToSpeech({
    storage: ports.storage.kv,
    events: ports.events,
    notifier,
    getText: (key, defaultText) => ports.locale.getText(key, defaultText),
    audioProviders: [edge],
    players: [player],
  })
}

export const createTtsService = (ports: TtsCreatePorts): ITtsService => {
  let instance: ITextToSpeech | undefined
  let initPromise: Promise<ITextToSpeech> | undefined

  return {
    get: async () => {
      if (instance) {
        return instance
      }
      if (!initPromise) {
        initPromise = createTts(ports)
          .then((tts) => {
            instance = tts
            return tts
          })
          .catch((error) => {
            initPromise = undefined
            throw error
          })
      }
      return initPromise
    },
    reset: async () => {
      if (instance) {
        await instance.dispose()
      }
      instance = undefined
      initPromise = undefined
    },
  }
}
