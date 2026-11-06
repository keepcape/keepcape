import type { IDisposable } from '@foxycape/core/kernal'
import type { TtsEngineOptions, TtsVoice, VoiceSettings } from './TtsSettings'

export interface ITtsAudioProvider extends IDisposable {
  get available(): boolean
  get name(): string
  get options(): TtsEngineOptions
  changeOptions(options: TtsEngineOptions): Promise<void>
  initialize(): Promise<boolean>
  getAudio(text: string, voiceSettings?: VoiceSettings, options?: TtsAudioOptions): Promise<TtsAudioResult>
  getVoices(): Promise<TtsVoice[]>
  get type(): AudioSourceType
}

export const TtsAudioErrorCode = {
  aborted: 1,
  connectFailed: 2,
  failed: 3,
} as const

export type TtsAudioErrorCode = (typeof TtsAudioErrorCode)[keyof typeof TtsAudioErrorCode]

export class TtsAudioResult {
  success: boolean
  code?: TtsAudioErrorCode | number
  audio?: string | Blob
  chunks?: TtsChunk[]
  description?: string
}

export type AudioSourceType = 'builtin' | 'online'

export interface TtsChunk {
  type: 'audio' | 'WordBoundary' | 'SentenceBoundary'
  data?: Uint8Array
  duration?: number
  offset?: number
  text?: string
}

export interface TtsAudioOptions {
  signal?: AbortSignal
}
