import type { Progress } from '@foxycape/core/kernal'
import type { IOwner } from '@/identity/IOwner'
import type { IStorage } from '@/storage/IStorage'
import { ColdStartReadingStore } from './coldStartReading'

export type ReadingProgressTouch = {
  simpleId: string
  durationSeconds: number
  progress?: number
  readingProgress?: Progress
}

/** Update the shelf row and the cold-start index after a reading tick. */
export const applyReadingProgress = async (
  storage: IStorage,
  owner: IOwner,
  input: ReadingProgressTouch,
) => {
  const ownerId = await owner.getOwnerId()
  const existing = await storage.resource.getBySimpleId(ownerId, input.simpleId)
  if (existing?.id == null) {
    return
  }
  const next = {
    ...existing,
    lastReadDate: Date.now(),
    duration: (existing.duration ?? 0) + Math.max(0, input.durationSeconds),
    ...(input.progress != null ? { progress: input.progress } : {}),
    ...(input.readingProgress ? { readingProgress: input.readingProgress } : {}),
  }
  await storage.resource.update(ownerId, next)
  try {
    await new ColdStartReadingStore(storage.kv).apply(ownerId, next)
  } catch {
    // The next full shelf load rewrites the index.
  }
}
