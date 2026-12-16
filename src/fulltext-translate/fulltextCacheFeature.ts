import type { ICacheFeature } from '@/cache'
import { FULLTEXT_TRANSLATE_DIR } from './paths'

export const fulltextCacheFeature: ICacheFeature = {
  id: 'fulltext',
  relative: FULLTEXT_TRANSLATE_DIR,
  isSafe: true,
}
