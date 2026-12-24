import type { IFileVisitor } from '@/fileVisitor'
import type { IOwner } from '@/identity/IOwner'
import type { RegisterFormatCapabilitiesPorts } from '@/mediaTypes/registerFormatCapabilities'
import type { IStorage } from '@/storage/IStorage'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import type { HeadlessFileLoaderPorts } from './createHeadlessFileLoader'

export type CoverExtractPorts = HeadlessFileLoaderPorts &
  RegisterFormatCapabilitiesPorts & {
    fileVisitor: IFileVisitor
    storage: IStorage
    owner: IOwner
    globalWorker: IGlobalWorker
  }
