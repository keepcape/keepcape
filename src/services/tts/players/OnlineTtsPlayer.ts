import { startsWithAny } from '@foxycape/core/kernal/common/text'
import type { ITtsPlayer, PlayerType, TtsPlayerEventMap } from '../ITtsPlayer'
import { TtsSettings, VoiceSettings, type Utterance } from '../TtsSettings'

export class OnlineTtsPlayer implements ITtsPlayer {
  private audio: HTMLAudioElement | null
  protected playingUtterance: Utterance | null = null
  private currentSpeaking = false
  private currentPaused = false
  protected isCanceled = true
  private playRequested = false
  private outputReady = false
  private enableEmitException = true
  private isDetachingSrc = false
  protected ttsSettings: TtsSettings
  private eventListeners: { [K in keyof TtsPlayerEventMap]?: Array<(e: TtsPlayerEventMap[K]) => void> } = {}
  protected voiceSettings: VoiceSettings
  protected isLast = false

  constructor() {
    this.audio = null
    this.ttsSettings = new TtsSettings()
    this.voiceSettings = new VoiceSettings()
  }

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
    if (listeners.length === 0) {
      delete this.eventListeners[eventName]
    }
  }

  protected emitEvent = <K extends keyof TtsPlayerEventMap>(eventName: K, e: TtsPlayerEventMap[K]) => {
    this.eventListeners[eventName]?.forEach((listener) => listener(e))
  }

  get type(): PlayerType {
    return 'online'
  }

  setSettings = async (ttsSettings: TtsSettings, voiceSettings: VoiceSettings) => {
    this.ttsSettings = ttsSettings
    this.voiceSettings = voiceSettings
  }

  setRate = async (val: number) => {
    this.ttsSettings.rate = val
    if (this.audio) {
      this.audio.playbackRate = val
    }
  }

  setVolume = async (val: number) => {
    this.ttsSettings.volume = val
    if (this.audio) {
      this.audio.volume = val
    }
  }

  play = async (utterance: Utterance, isLast?: boolean) => {
    if (!utterance) {
      return
    }
    const continueSpeaking = this.currentSpeaking
    this.playingUtterance = utterance
    this.isLast = isLast ?? false
    this.isCanceled = false
    this.outputReady = false
    this.playRequested = true
    this.enableEmitException = true
    if (continueSpeaking) {
      this.resetSpeakState(true, false)
    }
    await this.playAudio(utterance)
  }

  pause = async () => {
    this.resetSpeakState(false, true)
    this.pauseAudio()
  }

  resume = async () => {
    if (this.audio) {
      try {
        await this.audio.play()
      } catch (e) {
        if (!this.isPlayInterruptedError(e)) {
          throw e
        }
      }
    }
    this.resetSpeakState(true, false)
  }

  stop = async () => {
    this.enableEmitException = false
    this.isCanceled = true
    this.playRequested = false
    this.outputReady = false
    this.resetSpeakState(false, false)
    this.closeAudio()
  }

  get speaking(): boolean {
    return this.currentSpeaking
  }

  get paused(): boolean {
    return this.currentPaused
  }

  dispose = async () => {
    await this.stop()
    this.eventListeners = {}
  }

  protected initializeAudio = () => {
    if (this.audio) {
      return
    }
    this.audio = new Audio()
    this.audio.loop = false
    this.audio.addEventListener('playing', () => {
      this.onOutputStart(this.playingUtterance)
    })
    this.audio.addEventListener('pause', () => {
      if (this.isDetachingSrc || (!this.outputReady && !this.currentPaused)) {
        return
      }
      this.onPause(this.playingUtterance)
    })
    this.audio.addEventListener('timeupdate', () => {
      this.onTimeUpdate(this.audio?.currentTime ?? 0, this.playingUtterance)
    })
    this.audio.addEventListener('ended', () => {
      if (this.isDetachingSrc || !this.outputReady) {
        return
      }
      void this.onEnd(this.playingUtterance)
    })
    this.audio.addEventListener('error', (e) => {
      if (this.isDetachingSrc || !this.audio?.getAttribute('src')) {
        return
      }
      this.onError(e, this.playingUtterance)
    })
  }

  protected playAudio = async (utterance: Utterance) => {
    if (!this.playRequested || this.isCanceled) {
      return
    }
    if (!utterance.audio) {
      await this.onEnd(utterance)
      return
    }
    if (!this.audio) {
      this.initializeAudio()
    }
    this.preload(utterance)
    const audioUrl = (utterance as Utterance & { audioUrl?: string }).audioUrl
    if (audioUrl && this.audio) {
      this.audio.src = audioUrl
      if (this.ttsSettings.rate != null) {
        this.audio.playbackRate = this.ttsSettings.rate
      }
      if (this.ttsSettings.volume != null) {
        this.audio.volume = this.ttsSettings.volume
      }
    }
    await this.tryPlayAudio()
    if (this.outputReady || this.isCanceled || !this.playRequested) {
      return
    }
    await new Promise<void>((resolve) => {
      queueMicrotask(resolve)
    })
  }

  protected preload = (utterance: Utterance) => {
    if (!utterance?.audio) {
      return
    }
    const withUrl = utterance as Utterance & { audioUrl?: string }
    if (typeof utterance.audio === 'string') {
      withUrl.audioUrl = utterance.audio
      return
    }
    withUrl.audioUrl = URL.createObjectURL(utterance.audio)
  }

  private detachAudioSrc = () => {
    const audio = this.audio
    if (!audio) {
      return
    }
    this.isDetachingSrc = true
    try {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    } finally {
      this.isDetachingSrc = false
    }
  }

  protected unload = (utterance: Utterance) => {
    const audioUrl = (utterance as Utterance & { audioUrl?: string }).audioUrl
    if (!audioUrl || !startsWithAny(audioUrl, true, 'blob://', 'blob:')) {
      return
    }
    const audio = this.audio
    const attached = audio?.getAttribute('src') === audioUrl || audio?.src === audioUrl
    if (attached) {
      this.detachAudioSrc()
    }
    URL.revokeObjectURL(audioUrl)
  }

  private isPlayInterruptedError = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

  protected tryPlayAudio = async () => {
    if (!this.audio) {
      return
    }
    try {
      await this.audio.play()
    } catch (e) {
      if (this.isPlayInterruptedError(e)) {
        return
      }
      const utterance = this.playingUtterance
      if (!utterance) {
        return
      }
      this.unload(utterance)
      if (this.enableEmitException) {
        this.emitEvent('error', {
          utterance,
          error: e instanceof Error ? e : new Error(String(e)),
        })
      }
    }
  }

  protected pauseAudio = () => {
    this.audio?.pause()
  }

  protected closeAudio = () => {
    this.detachAudioSrc()
  }

  protected onOutputStart = (utterance: Utterance | null) => {
    if (this.isCanceled || !this.playRequested) {
      return
    }
    this.outputReady = true
    this.enableEmitException = true
    this.resetSpeakState(true, false)
    this.emitEvent('start', { utterance: utterance ?? undefined })
  }

  protected onPause = (utterance: Utterance | null) => {
    this.emitEvent('pause', { utterance: utterance ?? undefined })
  }

  protected onEnd = async (utterance: Utterance | null) => {
    if (!utterance) {
      return
    }
    this.unload(utterance)
    if (this.isLast) {
      this.resetSpeakState(false, false)
    }
    this.emitEvent('end', { utterance })
  }

  protected onTimeUpdate = (currentTime: number, utterance: Utterance | null) => {
    this.emitEvent('timeupdate', { currentTime, utterance: utterance ?? undefined })
  }

  protected onError = (e: ErrorEvent, utterance: Utterance | null) => {
    if (this.enableEmitException) {
      this.emitEvent('error', { utterance: utterance ?? undefined, error: e.error })
    }
  }

  protected resetSpeakState = (speaking: boolean, paused: boolean) => {
    this.currentSpeaking = speaking
    this.currentPaused = paused
  }
}
