import { describe, expect, it } from 'vitest'
import {
  addTokenStat,
  buildLast7Days,
  fetchTokenStatistics,
  formatTokenAmount,
  getAiQuotaStatus,
  parseStatisticsData,
  refreshAvailableAiTokenCount,
  toDurationKey,
} from '@/user-center/aiUsage'

describe('ai usage helpers', () => {
  it('formats token amounts without a B suffix', () => {
    expect(formatTokenAmount()).toBe('0')
    expect(formatTokenAmount(Number.NaN)).toBe('0')
    expect(formatTokenAmount(0)).toBe('0')
    expect(formatTokenAmount(999)).toBe('999')
    expect(formatTokenAmount(1000)).toBe('1K')
    expect(formatTokenAmount(12800)).toBe('12.8K')
    expect(formatTokenAmount(1_000_000)).toBe('1M')
    expect(formatTokenAmount(3_400_000)).toBe('3.4M')
  })

  it('maps remaining quota to plenty, low, or exhausted', () => {
    expect(getAiQuotaStatus(undefined)).toBe('exhausted')
    expect(getAiQuotaStatus(0)).toBe('exhausted')
    expect(getAiQuotaStatus(5000)).toBe('low')
    expect(getAiQuotaStatus(5001)).toBe('plenty')
    expect(getAiQuotaStatus(128000)).toBe('plenty')
  })

  it('sums input, output and cache counts', () => {
    expect(addTokenStat(10, 4, 2)).toBe(16)
    expect(addTokenStat(undefined, 3)).toBe(3)
  })

  it('parses array or itemList payloads', () => {
    expect(parseStatisticsData(null)).toEqual([])
    expect(parseStatisticsData({ itemList: [{ duration: '20260912', inputTokenCount: 4 }] })).toEqual([
      { duration: '20260912', inputTokenCount: 4 },
    ])
    expect(parseStatisticsData([{ duration: '20260912', inputTokenCount: 4 }])).toEqual([
      { duration: '20260912', inputTokenCount: 4 },
    ])
  })

  it('fills the last 7 local days and zeroes missing ones', () => {
    const now = new Date(2026, 8, 12)
    const days = buildLast7Days(
      [
        { duration: '20260912', inputTokenCount: 10, outputTokenCount: 2, cacheTokenCount: 1 },
        { duration: '20260910', inputTokenCount: 4 },
        { duration: '20260801', inputTokenCount: 99 },
      ],
      now,
    )
    expect(days.map((day) => day.duration)).toEqual([
      '20260906',
      '20260907',
      '20260908',
      '20260909',
      '20260910',
      '20260911',
      '20260912',
    ])
    expect(days.map((day) => day.tokens)).toEqual([0, 0, 0, 0, 4, 0, 13])
    expect(toDurationKey(now)).toBe('20260912')
  })

  it('loads aggregated TokenStatistics for the last 7 days', async () => {
    const calls: unknown[][] = []
    const get = async (...args: unknown[]) => {
      calls.push(args)
      return {
        success: true,
        data: [{ duration: '20260912', inputTokenCount: 6, outputTokenCount: 1 }],
      }
    }
    await expect(fetchTokenStatistics({ get } as never)).resolves.toEqual([
      { duration: '20260912', inputTokenCount: 6, outputTokenCount: 1 },
    ])
    expect(calls[0]).toEqual([
      '/reader/ai/TokenStatistics',
      { type: 'day', mode: 'aggregation', days: 7 },
      true,
    ])
  })

  it('throws when TokenStatistics fails', async () => {
    const get = async () => ({ success: false, description: 'denied' })
    await expect(fetchTokenStatistics({ get } as never)).rejects.toThrow('denied')
  })

  it('refreshes remaining quota from tokeninfo', async () => {
    const saved: Array<{ availableAITokenCount?: number }> = []
    const get = async () => ({ success: true, data: { availableAITokenCount: 2400 } })
    const account = {
      getUser: async () => ({ availableAITokenCount: 100, accessToken: 'tok' }),
      saveUser: async (user: { availableAITokenCount?: number }) => {
        saved.push(user)
      },
    }
    await expect(refreshAvailableAiTokenCount({ get } as never, account as never)).resolves.toBe(2400)
    expect(saved[0]?.availableAITokenCount).toBe(2400)
  })
})
