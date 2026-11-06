import type { IDevice } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IKVStorage } from '@/storage/IKVStorage'
import { BrowserCommunicate } from '../../engines/EdgeTTS/browser-communicate'
import { BrowserDRM } from '../../engines/EdgeTTS/browser-drm'
import { SEC_MS_GEC_VERSION, STREAM_WEBM_MIME, VOICE_LIST_URL } from '../../engines/EdgeTTS/constants'
import type { AudioSourceType, ITtsAudioProvider, TtsAudioOptions, TtsChunk } from '../../ITtsAudioProvider'
import { TtsAudioErrorCode, TtsAudioResult } from '../../ITtsAudioProvider'
import { WebSocketError } from '../../engines/EdgeTTS/exceptions'
import { TtsEngineOptions, TtsSettings, VoiceSettings, type TtsVoice } from '../../TtsSettings'

const isConnectFailure = (error: unknown) => {
  if (error instanceof WebSocketError) {
    return true
  }
  if (!(error instanceof Error)) {
    return false
  }
  const message = error.message.toLowerCase()
  return (
    message.includes('websocket') ||
    message.includes('connection timeout') ||
    message.includes('failed to create') ||
    message.includes('network')
  )
}

interface GetAudioCoalesceEntry {
  promise: Promise<TtsAudioResult>
  attachSignal(signal?: AbortSignal): void
}

interface EdgeVoice {
  Name: string
  ShortName: string
  Gender: string
  Locale: string
  SuggestedCodec: string
  FriendlyName: string
  Status: string
}

export class EdgeTtsAudioProvider implements ITtsAudioProvider {
  private currentOptions: TtsEngineOptions
  private readonly httpClient: IHttpClient
  private readonly storage: IKVStorage
  private readonly device: IDevice
  private readonly getAudioInFlight = new Map<string, GetAudioCoalesceEntry>()
  private currentAvailable = false
  private voices: TtsVoice[] = []

  constructor(storage: IKVStorage, httpClient: IHttpClient, device: IDevice) {
    this.storage = storage
    this.httpClient = httpClient
    this.device = device
    this.currentOptions = new TtsEngineOptions(TtsSettings.EdgeTtsEngineName, 'Edge TTS', false)
    this.currentOptions.supportWordBoundary = true
  }

  get available() {
    return this.currentAvailable
  }

  get name(): string {
    return TtsSettings.EdgeTtsEngineName
  }

  get options(): TtsEngineOptions {
    return this.currentOptions
  }

  changeOptions = async (options: TtsEngineOptions) => {
    if (!options) {
      return
    }
    if (!options.voiceSettings) {
      options.voiceSettings = new VoiceSettings()
    }
    this.currentOptions = options
    await this.storage.set<TtsEngineOptions>(TtsSettings.TtsEnginesTableName, this.name, options)
  }

  get type(): AudioSourceType {
    return 'online'
  }

  initialize = async (): Promise<boolean> => {
    const storedOptions = await this.storage.get<TtsEngineOptions>(TtsSettings.TtsEnginesTableName, this.name)
    if (storedOptions) {
      if (!storedOptions.voiceSettings) {
        storedOptions.voiceSettings = new VoiceSettings()
      }
      this.currentOptions = storedOptions
      this.currentOptions.supportWordBoundary = true
    }
    this.currentAvailable = true
    return true
  }

  private coalesceKey = (text: string, voiceName: string) => `${voiceName}\u0001${text}`

  private cloneTtsAudioResult = (r: TtsAudioResult): TtsAudioResult => {
    const cloned = new TtsAudioResult()
    cloned.success = r.success
    cloned.code = r.code
    cloned.audio = r.audio
    cloned.chunks = r.chunks ? r.chunks.slice() : undefined
    cloned.description = r.description
    return cloned
  }

  private runGetAudioWithRetries = async (
    text: string,
    voiceName: string,
    signal: AbortSignal,
  ): Promise<TtsAudioResult> => {
    const maxAttempts = 3
    const retryDelayMs = 600
    let lastError: unknown

    const failAborted = (): TtsAudioResult => {
      const result = new TtsAudioResult()
      result.success = false
      result.code = TtsAudioErrorCode.aborted
      result.description = 'Aborted'
      return result
    }

    const failWith = (error: unknown): TtsAudioResult => {
      const result = new TtsAudioResult()
      result.success = false
      result.description = error instanceof Error ? error.message : 'Unknown error'
      result.code = isConnectFailure(error) ? TtsAudioErrorCode.connectFailed : TtsAudioErrorCode.failed
      return result
    }

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (signal.aborted) {
        return failAborted()
      }
      try {
        const communicate = new BrowserCommunicate(text, {
          voice: voiceName,
          rate: '+0%',
          volume: '+0%',
          pitch: '+0Hz',
          connectionTimeout: 12_000,
          signal,
        })
        const audioChunks: Uint8Array[] = []
        const boundaryChunks: TtsChunk[] = []
        for await (const chunk of communicate.stream()) {
          if (chunk.type === 'audio' && chunk.data) {
            audioChunks.push(chunk.data)
          }
          if (chunk.type === 'WordBoundary' || chunk.type === 'SentenceBoundary') {
            boundaryChunks.push(chunk)
          }
        }
        const result = new TtsAudioResult()
        result.success = true
        result.audio = new Blob(audioChunks as BlobPart[], { type: STREAM_WEBM_MIME })
        result.chunks = boundaryChunks
        return result
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') {
          return failAborted()
        }
        lastError = e
        if (signal.aborted) {
          return failAborted()
        }
        if (isConnectFailure(e)) {
          break
        }
        if (attempt < maxAttempts - 1) {
          await new Promise<void>((resolve) => setTimeout(resolve, retryDelayMs))
        }
      }
    }

    return failWith(lastError)
  }

  getAudio = async (
    text: string,
    voiceSettings?: VoiceSettings,
    options?: TtsAudioOptions,
  ): Promise<TtsAudioResult> => {
    let voiceName = voiceSettings?.voiceName
    if (!voiceName) {
      const voices = await this.getVoices()
      const language = this.device.getLanguage().toLowerCase()
      const voice = voices.find((x) => x.lang.toLowerCase() === language)
      voiceName = voice?.name ?? 'en-US-AvaMultilingualNeural'
    }

    const key = this.coalesceKey(text, voiceName)
    let entry = this.getAudioInFlight.get(key)
    if (!entry) {
      const combined = new AbortController()
      const unregister: Array<() => void> = []
      const attachSignal = (sig?: AbortSignal) => {
        if (!sig) {
          return
        }
        if (sig.aborted) {
          combined.abort()
          return
        }
        const onAbort = () => combined.abort()
        sig.addEventListener('abort', onAbort)
        unregister.push(() => sig.removeEventListener('abort', onAbort))
      }
      attachSignal(options?.signal)
      const promise = this.runGetAudioWithRetries(text, voiceName, combined.signal).finally(() => {
        unregister.forEach((fn) => fn())
        this.getAudioInFlight.delete(key)
      })
      entry = { promise, attachSignal }
      this.getAudioInFlight.set(key, entry)
    } else {
      entry.attachSignal(options?.signal)
    }
    return this.cloneTtsAudioResult(await entry.promise)
  }

  getVoices = async (): Promise<TtsVoice[]> => {
    if (this.voices.length > 0) {
      return this.voices
    }
    try {
      const secMsGec = await BrowserDRM.generateSecMsGec()
      const finalUrl = `${VOICE_LIST_URL}&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}`
      const currentVoices = (await this.httpClient.get(finalUrl, { responseType: 'json' })) as EdgeVoice[]
      this.voices = (currentVoices ?? []).map((x) => {
        const localeParts = x.FriendlyName.split('-')
        const localeName = localeParts.length > 1 ? localeParts[localeParts.length - 1]?.trim() : ''
        const shortNameArr = x.ShortName.split('-')
        const displayName = shortNameArr[shortNameArr.length - 1]?.trim()?.replace('Neural', '')
        return {
          lang: x.Locale,
          isDefault: false,
          name: x.ShortName,
          voiceURI: '',
          displayName,
          gender: x.Gender,
          localeName,
        }
      })
      return this.voices
    } catch {
      return []
    }
  }

  dispose = async () => {}
}
