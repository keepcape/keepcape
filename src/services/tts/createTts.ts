import { DomNotifier } from '@/notifier/DomNotifier'
import { getHostContext } from '@/hostContext'
import type { ITextToSpeech } from './ITextToSpeech'
import { OnlineTtsPlayer } from './players/OnlineTtsPlayer'
import { EdgeTtsAudioProvider } from './providers/audio/EdgeTtsAudioProvider'
import { TextToSpeech } from './TextToSpeech'

let instance: ITextToSpeech | undefined
let initPromise: Promise<ITextToSpeech> | undefined

const createTts = async (): Promise<ITextToSpeech> => {
  const ctx = getHostContext()
  if (ctx.createTts) {
    return ctx.createTts()
  }
  const edge = new EdgeTtsAudioProvider(ctx.storage.kv, ctx.apiClient.httpClient, ctx.device)
  if (!(await edge.initialize())) {
    throw new Error('Edge TTS is not available')
  }
  const player = new OnlineTtsPlayer()
  const notifier = new DomNotifier()
  return new TextToSpeech({
    storage: ctx.storage.kv,
    events: ctx.events,
    notifier,
    getText: (key, defaultText) => ctx.locale.getText(key, defaultText),
    audioProviders: [edge],
    players: [player],
  })
}

export const getTts = async (): Promise<ITextToSpeech> => {
  if (instance) {
    return instance
  }
  if (!initPromise) {
    initPromise = createTts()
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
}

export const resetTts = async () => {
  if (instance) {
    await instance.dispose()
  }
  instance = undefined
  initPromise = undefined
}
