import type { IKVStorage } from '@/storage/IKVStorage'
import type { ITtsService } from '@/services/tts/ITtsService'
import { VoiceSettings } from '@/services/tts/TtsSettings'
import {
  patchResourceSettings,
  readResourceSettings,
  type LookupSpeakSettings,
} from '@/storage/resourceSettings'
import { clipUnstuckPassage } from './explainPassage'

export type LookupVoice = {
  voiceName: string
  lang: string
}

export type LookupVoiceSource = {
  voiceName?: string
  lang?: string
} | null | undefined

const namedVoice = (voice: LookupVoiceSource): LookupVoice | undefined => {
  const voiceName = voice?.voiceName?.trim() ?? ''
  if (!voiceName) {
    return undefined
  }
  const lang = voice?.lang?.trim() || new VoiceSettings().lang
  return { voiceName, lang }
}

export const defaultLookupVoice = (): LookupVoice => {
  const settings = new VoiceSettings()
  return { voiceName: settings.voiceName, lang: settings.lang }
}

export const resolveLookupSpeakVoice = (input: {
  bookVoice?: LookupVoiceSource
  ttsVoice?: LookupVoiceSource
}): LookupVoice => namedVoice(input.bookVoice) ?? namedVoice(input.ttsVoice) ?? defaultLookupVoice()

const asLookupSpeakSettings = (value: unknown): LookupSpeakSettings | undefined => {
  const voice = namedVoice(value as LookupVoiceSource)
  if (!voice) {
    return undefined
  }
  return voice
}

export const loadLookupSpeakVoice = async (
  kv: IKVStorage | undefined,
  simpleId?: string,
): Promise<LookupSpeakSettings | undefined> => {
  const id = simpleId?.trim()
  if (!id || !kv) {
    return undefined
  }
  const stored = await readResourceSettings(kv, { simpleId: id })
  return asLookupSpeakSettings(stored?.lookupSpeak)
}

export const saveLookupSpeakVoice = async (
  kv: IKVStorage | undefined,
  simpleId: string | undefined,
  voice: LookupSpeakSettings,
): Promise<void> => {
  const id = simpleId?.trim()
  const next = asLookupSpeakSettings(voice)
  if (!id || !next || !kv) {
    return
  }
  await patchResourceSettings(kv, { simpleId: id }, 'lookupSpeak', next)
}

export type LookupSpeakResult = 'playing' | 'failed' | 'aborted'

export type LookupSpeaker = {
  play: (text: string, voice: LookupVoice) => Promise<LookupSpeakResult>
  stop: () => void
  dispose: () => void
}

const isPlayableAudio = (audio: unknown): audio is Blob | string =>
  typeof audio === 'string' ? audio.length > 0 : audio instanceof Blob

export const createLookupSpeaker = (
  ttsService: ITtsService,
  hooks?: { onEnded?: () => void },
): LookupSpeaker => {
  const cache = new Map<string, Blob | string>()
  let audio: HTMLAudioElement | null = null
  let objectUrl = ''
  let abort: AbortController | null = null
  let playSeq = 0

  const releaseUrl = () => {
    if (!objectUrl) {
      return
    }
    URL.revokeObjectURL(objectUrl)
    objectUrl = ''
  }

  const stopPlayback = () => {
    const current = audio
    audio = null
    if (current) {
      current.onended = null
      current.pause()
      current.src = ''
    }
    releaseUrl()
  }

  const stop = () => {
    playSeq += 1
    abort?.abort()
    abort = null
    stopPlayback()
  }

  const dispose = () => {
    stop()
    cache.clear()
  }

  const play = async (text: string, voice: LookupVoice): Promise<LookupSpeakResult> => {
    stop()
    const seq = playSeq
    const spoken = clipUnstuckPassage(text)
    if (!spoken) {
      return 'failed'
    }
    const controller = new AbortController()
    abort = controller
    try {
      const tts = await ttsService.get()
      if (seq !== playSeq || controller.signal.aborted) {
        return 'aborted'
      }
      if (tts.speaking) {
        try {
          await tts.pause()
        } catch {
          // Pause can fail if the book player is already stopping.
        }
      }
      if (seq !== playSeq || controller.signal.aborted) {
        return 'aborted'
      }
      const voiceName = voice.voiceName.trim()
      if (!voiceName) {
        return 'failed'
      }
      const key = `${voiceName}\u0000${spoken}`
      let data = cache.get(key)
      if (!data) {
        const provider = tts.audioProvider
        if (!provider) {
          return 'failed'
        }
        const settings = new VoiceSettings()
        settings.voiceName = voiceName
        settings.lang = voice.lang.trim() || new VoiceSettings().lang
        const result = await provider.getAudio(spoken, settings, { signal: controller.signal })
        if (seq !== playSeq || controller.signal.aborted) {
          return 'aborted'
        }
        if (!result.success || !isPlayableAudio(result.audio)) {
          return 'failed'
        }
        data = result.audio
        cache.set(key, data)
      }
      if (seq !== playSeq || controller.signal.aborted) {
        return 'aborted'
      }
      const element = new Audio()
      if (typeof data === 'string') {
        element.src = data
      } else {
        objectUrl = URL.createObjectURL(data)
        element.src = objectUrl
      }
      audio = element
      element.onended = () => {
        if (audio !== element) {
          return
        }
        stopPlayback()
        hooks?.onEnded?.()
      }
      await element.play()
      if (seq !== playSeq) {
        stopPlayback()
        return 'aborted'
      }
      return 'playing'
    } catch {
      if (seq !== playSeq || controller.signal.aborted) {
        return 'aborted'
      }
      stopPlayback()
      return 'failed'
    } finally {
      if (abort === controller) {
        abort = null
      }
    }
  }

  return { play, stop, dispose }
}
