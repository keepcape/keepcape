import { joinRemoteCachePath } from '@/reader/remoteCachePath'
import { TTS_CACHE_DIR } from '@/services/tts/ttsCache'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { ITtsAudioProvider, TtsAudioOptions, TtsAudioResult } from '@/services/tts/ITtsAudioProvider'
import {
  TtsEngineOptions,
  TtsSettings,
  VoiceSettings,
  type TtsVoice,
} from '@/services/tts/TtsSettings'
import { callHarmony } from '../HarmonyBridge'

type TtsAvailable = {
  available?: boolean
}

type TtsVoicesResult = {
  voices?: TtsVoice[]
}

type TtsClipResult = {
  audioBase64?: string
  mimeType?: string
}

export class HarmonyEdgeTtsAudioProvider implements ITtsAudioProvider {
  private currentOptions = new TtsEngineOptions(TtsSettings.EdgeTtsEngineName, 'Edge TTS', false)
  private currentAvailable = false
  private voices: TtsVoice[] = []
  private cacheDir: string | null = null

  constructor(
    private readonly storage: IKVStorage,
    private readonly getCacheDir: () => Promise<string>,
  ) {}

  get available() {
    return this.currentAvailable
  }

  get name() {
    return TtsSettings.EdgeTtsEngineName
  }

  get options() {
    return this.currentOptions
  }

  get type() {
    return 'online' as const
  }

  changeOptions = async (options: TtsEngineOptions) => {
    if (!options) {
      return
    }
    if (!options.voiceSettings) {
      options.voiceSettings = new VoiceSettings()
    }
    this.currentOptions = options
    await callHarmony('ttsChangeProviderOptions', {
      engineName: TtsSettings.EdgeTtsEngineName,
      ttsEngineOptions: options,
    })
    await this.storage.set(TtsSettings.TtsEnginesTableName, this.name, options)
  }

  initialize = async () => {
    const stored = await this.storage.get<TtsEngineOptions>(TtsSettings.TtsEnginesTableName, this.name)
    if (stored) {
      if (!stored.voiceSettings) {
        stored.voiceSettings = new VoiceSettings()
      }
      this.currentOptions = stored
    }
    const result = await callHarmony<TtsAvailable>('ttsProviderInitialize', {
      engineName: TtsSettings.EdgeTtsEngineName,
      cacheDir: await this.getTtsCacheDir(),
      ttsEngineOptions: this.currentOptions,
    })
    this.currentAvailable = result.available === true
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
      return { success: false, description: 'Aborted' }
    }
    try {
      const result = await callHarmony<TtsClipResult>('ttsSynthesizeClip', {
        text: spoken,
        voiceName: voiceSettings?.voiceName ?? '',
        lang: voiceSettings?.lang ?? '',
      })
      if (options?.signal?.aborted) {
        return { success: false, description: 'Aborted' }
      }
      if (!result.audioBase64) {
        return { success: false, description: 'Received empty audio data' }
      }
      const bytes = audioBytesFromBase64(result.audioBase64)
      if (bytes.length === 0) {
        return { success: false, description: 'Received empty audio data' }
      }
      return {
        success: true,
        audio: new Blob([bytes], { type: result.mimeType || 'audio/mpeg' }),
      }
    } catch (error) {
      if (options?.signal?.aborted) {
        return { success: false, description: 'Aborted' }
      }
      return {
        success: false,
        description: error instanceof Error ? error.message : 'Could not synthesize audio',
      }
    }
  }

  getVoices = async () => {
    if (this.voices.length > 0) {
      return this.voices
    }
    try {
      const result = await callHarmony<TtsVoicesResult>('ttsGetVoices', {
        engineName: TtsSettings.EdgeTtsEngineName,
      })
      this.voices = result.voices ?? []
      return this.voices
    } catch {
      return []
    }
  }

  dispose = async () => {
    await callHarmony('ttsProviderDispose', {
      engineName: TtsSettings.EdgeTtsEngineName,
    }).catch(() => undefined)
  }

  private getTtsCacheDir = async () => {
    if (!this.cacheDir) {
      this.cacheDir = `${joinRemoteCachePath(await this.getCacheDir(), TTS_CACHE_DIR)}/`
    }
    return this.cacheDir
  }
}

const audioBytesFromBase64 = (audioBase64: string) => {
  const binary = atob(audioBase64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}
