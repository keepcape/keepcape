import { deriveReadStatus } from './readStatus'
import type { BookshelfItem } from './types'

export const COLD_START_RESUME_MS = 48 * 60 * 60 * 1000

export type TranslateFn = (key: string, fallback: string, named?: Record<string, string | number>) => string

export type ContinueReadingPick = {
  latest: BookshelfItem
  othersCount: number
}

export const listReadingItems = (resources: readonly BookshelfItem[]) =>
  resources
    .filter((item) => deriveReadStatus(item) === 'reading')
    .sort((a, b) => (b.lastReadDate ?? 0) - (a.lastReadDate ?? 0))

export const pickContinueReading = (resources: readonly BookshelfItem[]): ContinueReadingPick | null => {
  const reading = listReadingItems(resources)
  if (reading.length === 0) {
    return null
  }
  return {
    latest: reading[0],
    othersCount: reading.length - 1,
  }
}

export const pickColdStartResume = (resources: readonly BookshelfItem[], now: number) => {
  const reading = listReadingItems(resources)
  if (reading.length !== 1) {
    return null
  }
  const item = reading[0]
  const lastRead = item.lastReadDate
  if (typeof lastRead !== 'number' || !Number.isFinite(lastRead)) {
    return null
  }
  const elapsed = now - lastRead
  if (elapsed < 0 || elapsed >= COLD_START_RESUME_MS) {
    return null
  }
  return item
}

export const hasStartedReading = (item: Pick<BookshelfItem, 'progress' | 'lastReadDate'>) => {
  const progress = item.progress
  if (typeof progress === 'number' && Number.isFinite(progress) && progress > 0) {
    return true
  }
  return Boolean(item.lastReadDate)
}

export const formatRelativeLastRead = (timestamp: number, now: number, t: TranslateFn) => {
  const elapsed = Math.max(0, now - timestamp)
  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour
  if (elapsed < minute) {
    return t('bookshelf.continueReadingJustNow', 'Just now')
  }
  if (elapsed < hour) {
    const count = Math.floor(elapsed / minute)
    return t('bookshelf.continueReadingMinutesAgo', '{count}m ago', { count })
  }
  if (elapsed < day) {
    const count = Math.floor(elapsed / hour)
    return t('bookshelf.continueReadingHoursAgo', '{count}h ago', { count })
  }
  const count = Math.floor(elapsed / day)
  return t('bookshelf.continueReadingDaysAgo', '{count}d ago', { count })
}
