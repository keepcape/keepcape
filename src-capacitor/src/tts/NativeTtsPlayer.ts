import { App as CapacitorApp } from '@capacitor/app'
import { KeepcapeCapacitor } from 'keepcape-plugin'
import type { ITtsPlayer, PlayerType, TtsPlayMetadata, TtsPlayerEventMap } from '@/services/tts/ITtsPlayer'
import { TtsSettings, VoiceSettings, type Utterance } from '@/services/tts/TtsSettings'

export type NativeTtsPlayerDeps = {
  persistQueue?: (utterances: Utterance[]) => Promise<string>
}

export class NativeTtsPlayer implements ITtsPlayer {
  constructor(private readonly deps: NativeTtsPlayerDeps = {}) {}

  private eventListeners: {
    [K in keyof TtsPlayerEventMap]?: Array<(e: TtsPlayerEventMap[K]) => void>
  } = {}
  private currentSpeaking = false
  private currentPaused = false
  private isInitialized = false
  private ttsSettings = new TtsSettings()
  private voiceSettings = new VoiceSettings()
  private pluginListeners: Array<{ remove: () => Promise<void> }> = []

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
    await KeepcapeCapacitor.ttsPlayerSetMetaData({
      title: meta.title || 'Keepcape',
      coverUrl: typeof meta.cover === 'string' ? meta.cover : undefined,
    }).catch(() => undefined)
  }

  play = async (utterance: Utterance) => {
    if (!utterance) {
      return
    }
    await this.initializeIfNeeded()
    await KeepcapeCapacitor.ttsPlayerStartPlay({
      filePath: utterance.filePath,
      textId: utterance.textId,
    }).catch((error) => {
      this.onError(error, utterance)
    })
  }

  pause = async () => {
    await KeepcapeCapacitor.ttsPlayerAction({ action: 'pause' }).catch(() => undefined)
  }

  resume = async () => {
    await KeepcapeCapacitor.ttsPlayerAction({ action: 'resume' }).catch(() => undefined)
  }

  stop = async () => {
    await KeepcapeCapacitor.ttsPlayerAction({ action: 'stop' }).catch(() => undefined)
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
    await Promise.all(this.pluginListeners.map((item) => item.remove().catch(() => undefined)))
    this.pluginListeners = []
    this.resetSpeakState(false, false)
    await KeepcapeCapacitor.ttsDispose().catch(() => undefined)
  }

  private resetNativeSettings = async () => {
    await KeepcapeCapacitor.ttsSetSettings({
      rate: this.ttsSettings.rate,
      volume: this.ttsSettings.volume,
    }).catch(() => undefined)
  }

  private initializeIfNeeded = async () => {
    if (this.isInitialized) {
      return
    }
    this.isInitialized = true
    const stateChanged = await KeepcapeCapacitor.addListener(
      'ttsPlayerStateChanged',
      (state: {
        state: 'start' | 'pause' | 'end' | 'stop' | 'loading' | 'timeupdate' | 'error'
        utterance: Utterance
        currentTime?: number
        external?: boolean
      }) => {
        if (state.state === 'start') {
          this.resetSpeakState(true, false)
          this.emitEvent('start', { utterance: state.utterance })
        } else if (state.state === 'pause') {
          this.resetSpeakState(false, true)
          this.emitEvent('pause', { utterance: state.utterance })
        } else if (state.state === 'end') {
          this.resetSpeakState(false, false)
          this.emitEvent('end', { utterance: state.utterance })
        } else if (state.state === 'stop') {
          this.resetSpeakState(false, false)
          if (state.external) {
            this.emitEvent('cancel', { utterance: state.utterance })
          }
        } else if (state.state === 'loading') {
          this.emitEvent('loading', { utterance: state.utterance })
        } else if (state.state === 'error') {
          this.onError(new Error('TTS error'), state.utterance)
        } else if (state.state === 'timeupdate') {
          this.emitEvent('timeupdate', {
            currentTime: state.utterance?.currentTime ?? state.currentTime ?? 0,
            utterance: state.utterance,
          })
        }
      },
    ).catch(() => undefined)
    const resume = await CapacitorApp.addListener('resume', async () => {
      const state = await KeepcapeCapacitor.ttsPlayerGetState()
      this.resetSpeakState(state.speaking, state.paused)
    })
    if (stateChanged) {
      this.pluginListeners.push(stateChanged)
    }
    this.pluginListeners.push(resume)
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
