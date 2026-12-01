import type { IDisposable } from '@foxycape/core/kernal'
import type { TtsSettings, Utterance, VoiceSettings } from './TtsSettings'

export interface ITtsPlayer extends IDisposable {
  addEventListener<K extends keyof TtsPlayerEventMap>(
    eventName: K,
    listener: (e: TtsPlayerEventMap[K]) => void,
  ): void
  removeEventListener<K extends keyof TtsPlayerEventMap>(
    eventName: K,
    listener: (e: TtsPlayerEventMap[K]) => void,
  ): void
  get type(): PlayerType
  setSettings(ttsSettings: TtsSettings, voiceSettings: VoiceSettings): Promise<void>
  setRate(val: number): Promise<void>
  setVolume(val: number): Promise<void>
  play(utterance: Utterance, isLast?: boolean): Promise<void>
  pause(): Promise<void>
  resume(): Promise<void>
  stop(): Promise<void>
  get speaking(): boolean
  get paused(): boolean
  setMetadata?(meta: TtsPlayMetadata): Promise<void>
  /** Persist the utterance queue (native players synthesize from a file). */
  prepareQueue?(utterances: Utterance[]): Promise<void>
}

export class TtsPlayOptions {
  utterances?: Utterance[]
  forcePlay?: boolean
  reserveTexts?: boolean
  metadata?: TtsPlayMetadata
  extractingCallback?: (total: number, index: number, url: string, text: string) => Promise<void>
}

export interface TtsPlayMetadata {
  title?: string
  cover?: string | ArrayBuffer
}

export type PlayerType = 'builtin' | 'online' | 'native'

export interface TtsPlayerStartEvent {
  utterance?: Utterance
}

export interface TtsPlayerPauseEvent {
  utterance?: Utterance
}

export interface TtsPlayerEndEvent {
  utterance?: Utterance
}

/** 系统状态栏或媒体会话要求完全停止。应用自己调用 stop() 时不会发出。 */
export interface TtsPlayerCancelEvent {
  utterance?: Utterance
}

export interface TtsPlayerErrorEvent {
  error?: unknown
  utterance?: Utterance
}

export interface TtsPlayerTimeUpdateEvent {
  currentTime: number
  utterance?: Utterance
}

export interface TtsPlayerLoadingEvent {
  utterance?: Utterance
}

export interface TtsPlayerEventMap {
  start: TtsPlayerStartEvent
  pause: TtsPlayerPauseEvent
  end: TtsPlayerEndEvent
  cancel: TtsPlayerCancelEvent
  error: TtsPlayerErrorEvent
  timeupdate: TtsPlayerTimeUpdateEvent
  loading: TtsPlayerLoadingEvent
}
