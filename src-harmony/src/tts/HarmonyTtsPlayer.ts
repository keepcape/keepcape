import type { ITtsPlayer, PlayerType, TtsPlayMetadata, TtsPlayerEventMap } from '@/services/tts/ITtsPlayer'
import { TtsSettings, VoiceSettings, type Utterance } from '@/services/tts/TtsSettings'
import { callHarmony, onHarmonyEvent } from '../HarmonyBridge'

export type HarmonyTtsPlayerDeps = {
  persistQueue?: (utterances: Utterance[]) => Promise<string>
}

type TtsStatePayload = {
  state?: 'start' | 'pause' | 'end' | 'stop' | 'loading' | 'timeupdate' | 'error'
  utterance?: Utterance
  currentTime?: number
}

type TtsPlayerState = {
  speaking?: boolean
  paused?: boolean
}

export class HarmonyTtsPlayer implements ITtsPlayer {
  constructor(private readonly deps: HarmonyTtsPlayerDeps = {}) {}

  private eventListeners: {
    [K in keyof TtsPlayerEventMap]?: Array<(e: TtsPlayerEventMap[K]) => void>
  } = {}
  private currentSpeaking = false
  private currentPaused = false
  private isInitialized = false
  private ttsSettings = new TtsSettings()
  private voiceSettings = new VoiceSettings()
  private removeEvents: Array<() => void> = []

  addEventListener = <K extends keyof TtsPlayerEventMap>(
    eventName: K,
    listener: (e: TtsPlayerEventMap[K]) => void,
  ) => {
    const listeners = this.eventListeners[eventName] ?? []
    listeners.push(listener)
    this.eventListeners[eventName] = listeners
  }

  removeEventListener = <K extends keyof TtsPlayerEventMap>(
    eventName: K,
    listener: (e: TtsPlayerEventMap[K]) => void,
  ) => {
    const listeners = this.eventListeners[eventName]
    if (!listeners) {
      return
    }
    const index = listeners.indexOf(listener)
    if (index >= 0) {
      listeners.splice(index, 1)
    }
  }

  private emitEvent = <K extends keyof TtsPlayerEventMap>(eventName: K, e: TtsPlayerEventMap[K]) => {
    this.eventListeners[eventName]?.forEach((listener) => listener(e))
  }

  get type(): PlayerType {
    return 'native'
  }

  setSettings = async (ttsSettings: TtsSettings, voiceSettings: VoiceSettings) => {
    this.ttsSettings = ttsSettings
    this.voiceSettings = voiceSettings
    await this.resetNativeSettings()
  }

  setRate = async (val: number) => {
    this.ttsSettings.rate = val
    await this.resetNativeSettings()
  }

  setVolume = async (val: number) => {
    this.ttsSettings.volume = val
    await this.resetNativeSettings()
  }

  prepareQueue = async (utterances: Utterance[]) => {
    if (!this.deps.persistQueue || utterances.length === 0) {
      return
    }
    const path = await this.deps.persistQueue(utterances)
    for (const item of utterances) {
      item.filePath = path
    }
  }

  setMetadata = async (meta: TtsPlayMetadata) => {
    await callHarmony('ttsPlayerSetMetaData', {
      title: meta.title || 'Keepcape',
      coverUrl: typeof meta.cover === 'string' ? meta.cover : undefined,
    }).catch(() => undefined)
  }

  play = async (utterance: Utterance) => {
    if (!utterance) {
      return
    }
    await this.initializeIfNeeded()
    await callHarmony('ttsPlayerStartPlay', {
      filePath: utterance.filePath,
      textId: utterance.textId,
    }).catch((error: unknown) => {
      this.onError(error, utterance)
    })
  }

  pause = async () => {
    await callHarmony('ttsPlayerAction', { action: 'pause' }).catch(() => undefined)
  }

  resume = async () => {
    await callHarmony('ttsPlayerAction', { action: 'resume' }).catch(() => undefined)
  }

  stop = async () => {
    await callHarmony('ttsPlayerAction', { action: 'stop' }).catch(() => undefined)
    this.resetSpeakState(false, false)
  }

  get speaking() {
    return this.currentSpeaking
  }

  get paused() {
    return this.currentPaused
  }

  dispose = async () => {
    this.eventListeners = {}
    this.isInitialized = false
    for (const remove of this.removeEvents) {
      remove()
    }
    this.removeEvents = []
    this.resetSpeakState(false, false)
    await callHarmony('ttsDispose').catch(() => undefined)
  }

  private resetNativeSettings = async () => {
    await callHarmony('ttsSetSettings', {
      rate: this.ttsSettings.rate,
      volume: this.ttsSettings.volume,
    }).catch(() => undefined)
  }

  private initializeIfNeeded = async () => {
    if (this.isInitialized) {
      return
    }
    this.isInitialized = true
    this.removeEvents.push(onHarmonyEvent((event, payload) => {
      if (event === 'ttsPlayerStateChanged') {
        this.onNativeState(payload as TtsStatePayload)
        return
      }
      if (event === 'resume') {
        void this.syncState()
      }
    }))
  }

  private syncState = async () => {
    const state = await callHarmony<TtsPlayerState>('ttsPlayerGetState').catch(() => undefined)
    if (!state) {
      return
    }
    this.resetSpeakState(state.speaking === true, state.paused === true)
  }

  private onNativeState = (state: TtsStatePayload) => {
    const utterance = state.utterance
    if (state.state === 'start') {
      this.resetSpeakState(true, false)
      this.emitEvent('start', { utterance })
    } else if (state.state === 'pause') {
      this.resetSpeakState(false, true)
      this.emitEvent('pause', { utterance })
    } else if (state.state === 'end' || state.state === 'stop') {
      this.resetSpeakState(false, false)
      this.emitEvent('end', { utterance })
    } else if (state.state === 'loading') {
      this.emitEvent('loading', { utterance })
    } else if (state.state === 'error') {
      if (!utterance) {
        this.resetSpeakState(false, false)
        return
      }
      this.onError(new Error('TTS error'), utterance)
    } else if (state.state === 'timeupdate') {
      this.emitEvent('timeupdate', {
        currentTime: utterance?.currentTime ?? state.currentTime ?? 0,
        utterance,
      })
    }
  }

  private onError = (error: unknown, utterance: Utterance) => {
    this.resetSpeakState(false, false)
    this.emitEvent('error', { utterance, error })
  }

  private resetSpeakState = (speaking: boolean, paused: boolean) => {
    this.currentSpeaking = speaking
    this.currentPaused = paused
  }
}
