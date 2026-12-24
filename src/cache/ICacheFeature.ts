import type { IFileVisitor } from '@/fileVisitor/IFileVisitor'
import type { IKVStorage } from '@/storage/IKVStorage'

export type CacheFeatureId = 'fulltext' | 'spineTexts' | 'fonts' | 'books' | 'collectedImages' | 'tts'

export type CacheFeatureContext = {
  fileVisitor: IFileVisitor
  storage: { kv: IKVStorage }
  resolvePath: (relative: string) => Promise<string>
}

export interface ICacheFeature {
  id: CacheFeatureId
  relative: string
  isSafe: boolean
  measure?: (context: CacheFeatureContext) => Promise<number>
  clear?: (context: CacheFeatureContext) => Promise<void>
}
