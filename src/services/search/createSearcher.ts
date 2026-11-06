import type { Reader } from '@foxycape/core/kernal'
import { markRaw } from 'vue'
import type { FulltextCompatContext } from '@/fulltext-translate/compat/types'
import { getHostContext } from '@/hostContext'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import type { ISearcher } from './ISearcher'

export type CreateSearcherOptions = {
  fulltext?: FulltextCompatContext
}

export type SearcherFactoryContext = {
  reader: Reader
  storage: IKVStorage
  globalWorker: IGlobalWorker
  options?: CreateSearcherOptions
}

export type SearcherFactory = (context: SearcherFactoryContext) => ISearcher | null

const factories: SearcherFactory[] = []

export const registerSearcherFactory = (factory: SearcherFactory): void => {
  if (!factories.includes(factory)) {
    factories.push(factory)
  }
}

export const createSearcher = (
  reader: Reader,
  options?: CreateSearcherOptions,
): ISearcher | null => {
  const { storage, globalWorker } = getHostContext()
  const context: SearcherFactoryContext = {
    reader,
    storage: storage.kv,
    globalWorker,
    options,
  }
  for (const factory of factories) {
    const searcher = factory(context)
    if (searcher) {
      return markRaw(searcher)
    }
  }
  return null
}
