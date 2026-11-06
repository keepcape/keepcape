import type { IDisposable } from '@foxycape/core/kernal'
import type { SpeechLocation, Utterance } from './TtsSettings'

export interface ITtsTextProvider extends IDisposable {
  get instanceId(): string
  getTexts(position?: Utterance | SpeechLocation, options?: TtsTextFetchOptions): Promise<Utterance[]>
  highlight(utterance: Utterance): Promise<void>
  removeHighlight(utterance: Utterance): Promise<void>
  clearHighlights(): Promise<void>
  syncLocation(utterance: Utterance, forceSync?: boolean): Promise<void>
  checkVisible(utterance: Utterance): Promise<ElementVisibleStatus>
}

export interface TtsTextFetchOptions {
  isStart?: boolean
  isGetTranslationText?: boolean
  extractingCallback?: (total: number, index: number, url: string, text: string) => Promise<void>
}

export type ElementVisibleStatus = 'visible' | 'hidden' | 'unknown'
