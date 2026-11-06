import type { IDisposable, IEventEmitter } from '@foxycape/core/kernal'
import type { ITtsAudioProvider } from './ITtsAudioProvider'
import type { ITtsPlayer, TtsPlayOptions } from './ITtsPlayer'
import type { ITtsTextProvider } from './ITtsTextProvider'
import type { TtsSettings, TtsVoice, Utterance, VoiceSettings } from './TtsSettings'

export interface ITextToSpeech extends IDisposable {
  get isSupport(): boolean
  get events(): IEventEmitter
  get settings(): TtsSettings
  get voiceSettings(): VoiceSettings
  changeSettings(settings: TtsSettings): Promise<void>
  changeTtsTextProvider(provider: ITtsTextProvider): Promise<void>
  get textProvider(): ITtsTextProvider | undefined
  changeAudioProvider(provider: ITtsAudioProvider): Promise<void>
  changePlayer(player: ITtsPlayer): Promise<void>
  get audioProviders(): ITtsAudioProvider[]
  get audioProvider(): ITtsAudioProvider | undefined
  getVoices(): Promise<TtsVoice[]>
  setVoice(voiceName: string, lang: string): Promise<void>
  setStyle(val: string): Promise<void>
  setRole(val: string): Promise<void>
  toggleAutoSyncLocation(val?: boolean): Promise<void>
  toggleHighlightWord(val?: boolean): Promise<void>
  gotoCurrentLocation(): Promise<void>
  setRate(val: number): Promise<void>
  setVolume(val: number): Promise<void>
  play(options?: TtsPlayOptions): Promise<void>
  pause(): Promise<void>
  resume(): Promise<void>
  get loading(): boolean
  get visible(): boolean
  get speaking(): boolean
  get paused(): boolean
  cancel(): Promise<void>
  clearQueueKeepingVisible(): Promise<void>
  getTexts(): Utterance[]
  get currentUtterance(): Utterance | undefined
  setNowPlaying(meta?: { title?: string; artist?: string; cover?: string | ArrayBuffer }): void
}
