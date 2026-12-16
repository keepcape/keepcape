import type { ICacheFeature } from '@/cache'
import { COLLECTED_IMAGES_DIR } from './collectedImage'

export const collectedImagesCacheFeature: ICacheFeature = {
  id: 'collectedImages',
  relative: COLLECTED_IMAGES_DIR,
  isSafe: false,
}
