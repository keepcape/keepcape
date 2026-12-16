import type { ICacheFeature } from '@/cache'

export const TTS_CACHE_DIR = 'tts'

export const ttsCacheFeature: ICacheFeature = {
  id: 'tts',
  relative: TTS_CACHE_DIR,
  isSafe: true,
}
