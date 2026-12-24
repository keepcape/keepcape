import type { ITextToSpeech } from './ITextToSpeech'

export type ITtsService = {
  get: () => Promise<ITextToSpeech>
  reset: () => Promise<void>
}
