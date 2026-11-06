import { splitReadingDuration } from './bookshelfStats'

type Translate = (key: string, fallback: string, params?: Record<string, string | number>) => string

export const formatReadingDuration = (seconds: number, t: Translate) => {
  const { hours, minutes, seconds: remain } = splitReadingDuration(seconds)
  if (hours >= 1) {
    if (minutes > 0 && remain > 0) {
      return t('bookshelf.durationHoursMinutesSeconds', '{hours}h {minutes}m {seconds}s', {
        hours,
        minutes,
        seconds: remain,
      })
    }
    if (minutes > 0) {
      return t('bookshelf.durationHoursMinutes', '{hours}h {minutes}m', { hours, minutes })
    }
    if (remain > 0) {
      return t('bookshelf.durationHoursSeconds', '{hours}h {seconds}s', { hours, seconds: remain })
    }
    return t('bookshelf.durationHours', '{hours}h', { hours })
  }
  if (minutes >= 1) {
    if (remain > 0) {
      return t('bookshelf.durationMinutesSeconds', '{minutes}m {seconds}s', { minutes, seconds: remain })
    }
    return t('bookshelf.durationMinutes', '{minutes}m', { minutes })
  }
  if (remain > 0) {
    return t('bookshelf.durationSeconds', '{seconds}s', { seconds: remain })
  }
  return t('bookshelf.durationZero', '0s')
}
