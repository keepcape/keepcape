import type { IAppCache } from '@/cache'
import { fulltextCacheFeature } from '@/fulltext-translate/fulltextCacheFeature'
import { collectedImagesCacheFeature } from '@/image/collectedImagesCacheFeature'
import { booksCacheFeature } from '@/reader/booksCache'
import { fontCacheFeature } from '@/services/font/fontCache'
import { spineTextsCacheFeature } from '@/services/texts/spineTextsCacheFeature'
import { ttsCacheFeature } from '@/services/tts/ttsCache'

export const registerAppCacheFeatures = (cache: IAppCache) => {
  cache.register(fulltextCacheFeature)
  cache.register(spineTextsCacheFeature)
  cache.register(ttsCacheFeature)
  cache.register(fontCacheFeature)
  cache.register(booksCacheFeature)
  cache.register(collectedImagesCacheFeature)
}
