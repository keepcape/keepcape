import type { IEventEmitter, ILocale } from '@foxycape/core/kernal'
import type { IFileVisitor } from '@/fileVisitor'
import type { IOwner } from '@/identity/IOwner'
import type { AiTranslatorContextDeps } from '@/services/translator/AiTranslatorContextDeps'
import type { IStorage } from '@/storage/IStorage'

export type FulltextCachePorts = {
  fileVisitor?: IFileVisitor
  storage?: Pick<IStorage, 'fulltextTranslation' | 'kv'>
  owner?: IOwner
}

export type BookGlossaryPorts = {
  storage: Pick<IStorage, 'bookGlossary'>
  owner: IOwner
}

export type ReadingOrientationPorts = {
  storage: Pick<IStorage, 'resource' | 'readingBackground'>
  owner: IOwner
}

export type FulltextTranslatePrefsHost = AiTranslatorContextDeps & {
  storage: IStorage
  locale: ILocale
}

export type FulltextTranslateRuntimeDeps = Omit<AiTranslatorContextDeps, 'events'> & {
  events: Pick<IEventEmitter, 'emit' | 'on' | 'off'>
} & FulltextCachePorts &
  BookGlossaryPorts &
  ReadingOrientationPorts
