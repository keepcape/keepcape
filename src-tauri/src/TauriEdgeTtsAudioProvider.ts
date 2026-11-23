import { invoke } from '@tauri-apps/api/core'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { AudioSourceType, ITtsAudioProvider, TtsAudioOptions, TtsChunk } from '@/services/tts/ITtsAudioProvider'
import { TtsAudioErrorCode, TtsAudioResult } from '@/services/tts/ITtsAudioProvider'
import { TtsEngineOptions, TtsSettings, VoiceSettings, type TtsVoice } from '@/services/tts/TtsSettings'

type NativeVoice = {
  name: string
  lang: string
  displayName: string
  localeName?: string | null
  gender?: string | null
}

type NativeChunk = {
  type: 'WordBoundary' | 'SentenceBoundary'
  offset: number
  duration: number
  text: string
}

type NativeAudio = {
  mimeType: string
  audioBase64: string
  chunks: NativeChunk[]
}

const DEFAULT_VOICE = 'en-US-AvaMultilingualNeural'

const isConnectFailure = (message: string) => {
  const text = message.toLowerCase()
  return (
    text.includes('websocket') ||
    text.includes('connect') ||
    text.includes('timeout') ||
    text.includes('tls') ||
    text.includes('reset')
  )
}

export class TauriEdgeTtsAudioProvider implements ITtsAudioProvider {
  private currentOptions = new TtsEngineOptions(TtsSettings.EdgeTtsEngineName, 'Edge TTS', false)
  private currentAvailable = false
  private voices: TtsVoice[] = []

  constructor(private readonly storage: IKVStorage) {
    this.currentOptions.supportWordBoundary = true
  }

  get available() {
    return this.currentAvailable
  }

  get name() {
    return TtsSettings.EdgeTtsEngineName
  }

  get options() {
    return this.currentOptions
  }

  get type(): AudioSourceType {
    return 'online'
  }

  changeOptions = async (options: TtsEngineOptions) => {
    if (!options) {
      return
    }
    if (!options.voiceSettings) {
      options.voiceSettings = new VoiceSettings()
    }
    options.supportWordBoundary = true
    this.currentOptions = options
    await this.storage.set(TtsSettings.TtsEnginesTableName, this.name, options)
  }

  initialize = async () => {
    const stored = await this.storage.get<TtsEngineOptions>(TtsSettings.TtsEnginesTableName, this.name)
    if (stored) {
      if (!stored.voiceSettings) {
        stored.voiceSettings = new VoiceSettings()
      }
      this.currentOptions = stored
      this.currentOptions.supportWordBoundary = true
    }
    this.currentAvailable = true
    return true
  }

  getAudio = async (
    text: string,
    voiceSettings?: VoiceSettings,
    options?: TtsAudioOptions,
  ): Promise<TtsAudioResult> => {
    const spoken = text.trim()
    if (!spoken) {
      return { success: false, description: 'Text is empty' }
    }
    if (options?.signal?.aborted) {
      return this.aborted()
    }
    const voice = await this.resolveVoice(voiceSettings)
    try {
      const result = await invoke<NativeAudio>('tts_synthesize', {
        text: spoken,
        voice: voice.name,
        lang: voice.lang,
      })
      if (options?.signal?.aborted) {
        return this.aborted()
      }
      const bytes = audioBytesFromBase64(result.audioBase64)
      if (bytes.length === 0) {
        return { success: false, code: TtsAudioErrorCode.failed, description: 'Received empty audio data' }
      }
      const audio = new TtsAudioResult()
      audio.success = true
      audio.audio = new Blob([bytes], { type: result.mimeType || 'audio/mpeg' })
      audio.chunks = result.chunks.map(toChunk)
      return audio
    } catch (error) {
      if (options?.signal?.aborted) {
        return this.aborted()
      }
      const description = error instanceof Error ? error.message : String(error)
      const failed = new TtsAudioResult()
      failed.success = false
      failed.description = description
      failed.code = isConnectFailure(description) ? TtsAudioErrorCode.connectFailed : TtsAudioErrorCode.failed
      return failed
    }
  }

  getVoices = async () => {
    if (this.voices.length > 0) {
      return this.voices
    }
    try {
      const voices = await invoke<NativeVoice[]>('tts_get_voices')
      this.voices = voices.map((voice) => ({
        name: voice.name,
        lang: voice.lang,
        displayName: voice.displayName,
        localeName: voice.localeName ?? undefined,
        gender: voice.gender ?? undefined,
        voiceURI: '',
        isDefault: false,
      }))
      return this.voices
    } catch {
      return []
    }
  }

  dispose = async () => {}

  private resolveVoice = async (voiceSettings?: VoiceSettings) => {
    const requested = voiceSettings ?? this.currentOptions.voiceSettings
    if (requested?.voiceName) {
      return {
        name: requested.voiceName,
        lang: requested.lang || 'en-US',
      }
    }
    const voices = await this.getVoices()
    const language = navigator.language.toLowerCase()
    const matched = voices.find((voice) => voice.lang.toLowerCase() === language)
    return {
      name: matched?.name ?? DEFAULT_VOICE,
      lang: matched?.lang ?? 'en-US',
    }
  }

  private aborted = () => {
    const result = new TtsAudioResult()
    result.success = false
    result.code = TtsAudioErrorCode.aborted
    result.description = 'Aborted'
    return result
  }
}

const toChunk = (chunk: NativeChunk): TtsChunk => ({
  type: chunk.type,
  offset: chunk.offset,
  duration: chunk.duration,
  text: chunk.text,
})

const audioBytesFromBase64 = (audioBase64: string) => {
  const binary = atob(audioBase64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}
