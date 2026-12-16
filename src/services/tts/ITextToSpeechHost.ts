import type { IEventEmitter, INotifier } from '@foxycape/core/kernal'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { ITtsAudioProvider } from './ITtsAudioProvider'
import type { ITtsPlayer } from './ITtsPlayer'

export interface ITextToSpeechHost {
  storage: IKVStorage
  events: IEventEmitter
  notifier: INotifier
  getText: (key: string, defaultText: string) => string
  audioProviders: ITtsAudioProvider[]
  players: ITtsPlayer[]
}

export type TtsRuntimeDeps = Pick<ITextToSpeechHost, 'storage' | 'events' | 'getText'>
