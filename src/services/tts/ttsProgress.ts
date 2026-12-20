import type { IKVStorage } from '@/storage/IKVStorage'

export const TTS_PROGRESS_TABLE = 'tts-progress'

export type TtsProgressRecord = {
  url: string
  offset: number
  layer: 'original' | 'translation'
  updatedAt: number
}

export const loadTtsProgress = async (
  kv: IKVStorage | undefined,
  simpleId: string,
): Promise<TtsProgressRecord | null> => {
  if (!simpleId || !kv) {
    return null
  }
  const stored = await kv.get<TtsProgressRecord>(TTS_PROGRESS_TABLE, simpleId)
  if (!stored || typeof stored.url !== 'string') {
    return null
  }
  return {
    url: stored.url,
    offset: typeof stored.offset === 'number' ? stored.offset : 0,
    layer: stored.layer === 'translation' ? 'translation' : 'original',
    updatedAt: typeof stored.updatedAt === 'number' ? stored.updatedAt : 0,
  }
}

export const saveTtsProgress = async (
  kv: IKVStorage | undefined,
  simpleId: string,
  record: Omit<TtsProgressRecord, 'updatedAt'>,
): Promise<void> => {
  if (!simpleId || !kv) {
    return
  }
  await kv.set(TTS_PROGRESS_TABLE, simpleId, {
    ...record,
    updatedAt: Date.now(),
  })
}
