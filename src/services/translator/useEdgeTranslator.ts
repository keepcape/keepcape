import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IStorage } from '@/storage/IStorage'
import { EdgeTranslator } from './EdgeTranslator'

export type EdgeTranslatorContextDeps = {
  httpClient: IHttpClient
  storage: IStorage
}

let cached: EdgeTranslator | undefined

export const resetEdgeTranslator = () => {
  cached = undefined
}

export const useEdgeTranslator = (deps: EdgeTranslatorContextDeps): EdgeTranslator => {
  if (!cached) {
    cached = new EdgeTranslator({
      httpClient: deps.httpClient,
      storage: deps.storage.kv,
    })
  }
  return cached
}
