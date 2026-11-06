import { describe, expect, it } from 'vitest'
import { formatDisplayDate, formatLocaleDate, toBcp47Locale } from '@/lib/formatDisplayDate'

const now = new Date(2026, 7, 30, 15, 4, 0)

const zh = {
  locale: 'zh-cn',
  todayLabel: '今天',
  yesterdayLabel: '昨天',
  now,
}

const en = {
  locale: 'en-us',
  todayLabel: 'Today',
  yesterdayLabel: 'Yesterday',
  now,
}

describe('toBcp47Locale', () => {
  it('canonicalizes language and region casing', () => {
    expect(toBcp47Locale('zh-cn')).toBe('zh-CN')
    expect(toBcp47Locale('en-us')).toBe('en-US')
    expect(toBcp47Locale('zh_CN')).toBe('zh-CN')
    expect(toBcp47Locale('pt-br')).toBe('pt-BR')
  })

  it('title-cases script and keeps region digits', () => {
    expect(toBcp47Locale('zh-hans-cn')).toBe('zh-Hans-CN')
    expect(toBcp47Locale('es-419')).toBe('es-419')
  })
})

describe('formatDisplayDate', () => {
  it('formats today and yesterday with clock', () => {
    expect(formatDisplayDate(new Date(2026, 7, 30, 8, 12), zh).label).toBe('今天 8:12')
    expect(formatDisplayDate(new Date(2026, 7, 29, 8, 12), zh).label).toBe('昨天 8:12')
    expect(formatDisplayDate(new Date(2026, 7, 30, 8, 12), en).label).toBe('Today 8:12')
    expect(formatDisplayDate(new Date(2026, 7, 29, 8, 12), en).label).toBe('Yesterday 8:12')
  })

  it('keeps time within 30 days in the local month-day form', () => {
    expect(formatDisplayDate(new Date(2026, 7, 15, 8, 12), zh).label).toBe('8月15日 8:12')
    expect(formatDisplayDate(new Date(2026, 7, 15, 8, 12), en).label).toBe('Aug 15, 8:12')
    expect(formatDisplayDate(new Date(2026, 6, 31, 8, 12), zh).label).toBe('7月31日 8:12')
  })

  it('keeps time and year when within 30 days but last year', () => {
    const january = {
      ...zh,
      now: new Date(2026, 0, 10, 9, 0, 0),
    }
    const januaryEn = {
      ...en,
      now: new Date(2026, 0, 10, 9, 0, 0),
    }
    expect(formatDisplayDate(new Date(2025, 11, 20, 8, 12), january).label).toBe(
      '2025年12月20日 8:12',
    )
    expect(formatDisplayDate(new Date(2025, 11, 20, 8, 12), januaryEn).label).toBe(
      'Dec 20, 2025, 8:12',
    )
  })

  it('drops clock after 30 days in the same year', () => {
    expect(formatDisplayDate(new Date(2026, 5, 15, 8, 12), zh).label).toBe('6月15日')
    expect(formatDisplayDate(new Date(2026, 5, 15, 8, 12), en).label).toBe('Jun 15')
  })

  it('shows year before this year', () => {
    expect(formatDisplayDate(new Date(2025, 7, 15, 8, 12), zh).label).toBe('2025年8月15日')
    expect(formatDisplayDate(new Date(2025, 7, 15, 8, 12), en).label).toBe('Aug 15, 2025')
  })

  it('puts the full local datetime on title', () => {
    expect(formatDisplayDate(new Date(2026, 7, 15, 8, 12), zh).title).toBe('2026年8月15日 8:12')
    expect(formatDisplayDate(new Date(2026, 7, 15, 8, 12), en).title).toBe('Aug 15, 2026, 8:12')
  })
})

describe('formatLocaleDate', () => {
  it('formats year / month / day with the current locale', () => {
    expect(formatLocaleDate('2020', 'zh-cn')).toBe('2020年')
    expect(formatLocaleDate('2020-01', 'zh-cn')).toBe('2020年1月')
    expect(formatLocaleDate('2020-01-01', 'zh-cn')).toBe('2020年1月1日')
    expect(formatLocaleDate('2020-01-01', 'en-us')).toBe('Jan 1, 2020')
  })

  it('parses date-only strings without utc day shift', () => {
    expect(formatLocaleDate('2020-01-01', 'en-us')).toBe('Jan 1, 2020')
  })

  it('localizes month-name dates and keeps free-form text', () => {
    expect(formatLocaleDate('January 1, 2020', 'zh-cn')).toBe('2020年1月1日')
    expect(formatLocaleDate('circa 1990', 'zh-cn')).toBe('circa 1990')
    expect(formatLocaleDate('', 'zh-cn')).toBe('')
  })
})
