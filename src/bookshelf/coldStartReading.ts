import type { IKVStorage } from '@/storage/IKVStorage'
import { pickColdStartResume } from './continueReading'
import { deriveReadStatus } from './readStatus'
import type { BookshelfItem } from './types'

export type ColdStartReadingEntry = {
  simpleId: string
  lastReadDate: number
}

type ReadingFields = Pick<BookshelfItem, 'simpleId' | 'progress' | 'lastReadDate' | 'manualReadStatus'>

const TABLE = 'coldstartreading'

const isEntry = (value: unknown): value is ColdStartReadingEntry => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const entry = value as ColdStartReadingEntry
  return (
    typeof entry.simpleId === 'string' &&
    entry.simpleId.trim() !== '' &&
    typeof entry.lastReadDate === 'number' &&
    Number.isFinite(entry.lastReadDate)
  )
}

const readingKey = (ownerId: string) => {
  const owner = ownerId?.toString()?.trim()
  return owner || 'anonymous'
}

export const readingSetFromResources = (resources: readonly ReadingFields[]): ColdStartReadingEntry[] => {
  const entries: ColdStartReadingEntry[] = []
  for (const item of resources) {
    const simpleId = item.simpleId?.trim()
    const lastReadDate = item.lastReadDate
    if (!simpleId || typeof lastReadDate !== 'number' || !Number.isFinite(lastReadDate)) {
      continue
    }
    if (deriveReadStatus(item) !== 'reading') {
      continue
    }
    entries.push({ simpleId, lastReadDate })
  }
  return entries
}

export const applyReadingSetChange = (
  entries: readonly ColdStartReadingEntry[],
  next: ReadingFields,
): ColdStartReadingEntry[] => {
  const simpleId = next.simpleId?.trim()
  if (!simpleId) {
    return [...entries]
  }
  const rest = entries.filter((entry) => entry.simpleId !== simpleId)
  const lastReadDate = next.lastReadDate
  if (deriveReadStatus(next) !== 'reading' || typeof lastReadDate !== 'number' || !Number.isFinite(lastReadDate)) {
    return rest
  }
  return [...rest, { simpleId, lastReadDate }]
}

export const pickStoredColdStart = (entries: readonly ColdStartReadingEntry[] | null, now: number) => {
  if (!entries) {
    return null
  }
  return pickColdStartResume(
    entries.map((entry) => ({ simpleId: entry.simpleId, lastReadDate: entry.lastReadDate })),
    now,
  )
}

/** Local index of in-progress books. One row per owner. Missing means not seeded yet. */
export class ColdStartReadingStore {
  constructor(private readonly storage: IKVStorage) {}

  read = async (ownerId: string): Promise<ColdStartReadingEntry[] | null> => {
    const value = await this.storage.get<unknown>(TABLE, readingKey(ownerId))
    if (value == null) {
      return null
    }
    if (!Array.isArray(value)) {
      return null
    }
    return value.filter(isEntry)
  }

  write = async (ownerId: string, entries: readonly ColdStartReadingEntry[]) => {
    await this.storage.set(TABLE, readingKey(ownerId), [...entries])
  }

  rewrite = async (ownerId: string, resources: readonly ReadingFields[]) => {
    await this.write(ownerId, readingSetFromResources(resources))
  }

  /** Leaves a missing record missing, so a partial update cannot pretend the shelf was scanned. */
  apply = async (ownerId: string, next: ReadingFields) => {
    const current = await this.read(ownerId)
    if (current == null) {
      return
    }
    await this.write(ownerId, applyReadingSetChange(current, next))
  }

  remove = async (ownerId: string, simpleId: string) => {
    const id = simpleId.trim()
    const current = await this.read(ownerId)
    if (!current || !id) {
      return
    }
    await this.write(
      ownerId,
      current.filter((entry) => entry.simpleId !== id),
    )
  }
}
