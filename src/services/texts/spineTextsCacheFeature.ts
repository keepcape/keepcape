import type { ICacheFeature } from '@/cache'
import { SPINE_TEXTS_DIR } from './ISpineTextsFileStore'

export const spineTextsCacheFeature: ICacheFeature = {
  id: 'spineTexts',
  relative: SPINE_TEXTS_DIR,
  isSafe: true,
}
