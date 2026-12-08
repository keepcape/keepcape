import type { IAccount } from '@/account'
import { asApiResult, type IApiClient } from '@/api'
import type { User } from '@/user/types'
import { parseUser } from '@/user/userQueries'

export const AI_USAGE_DAY_COUNT = 7
export const AI_QUOTA_LOW_THRESHOLD = 5000

export type TokenStatisticsRow = {
  id?: number
  platform?: string
  inputTokenCount?: number
  outputTokenCount?: number
  cacheTokenCount?: number
  duration?: string
  year?: number
}

export type DailyUsage = {
  duration: string
  tokens: number
  date: Date
}

export type AiQuotaStatus = 'plenty' | 'low' | 'exhausted'

const toFiniteToken = (value?: number) => {
  const next = Number(value)
  return Number.isFinite(next) ? next : 0
}

export const formatTokenAmount = (count?: number) => {
  const value = toFiniteToken(count)
  if (value <= 0) {
    return '0'
  }
  if (value >= 1_000_000) {
    const millions = value / 1_000_000
    const rounded = Math.round(millions * 10) / 10
    return `${Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)}M`
  }
  if (value >= 1000) {
    const thousands = value / 1000
    const rounded = Math.round(thousands * 10) / 10
    return `${Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)}K`
  }
  return String(Math.round(value))
}

export const getAiQuotaStatus = (available?: number): AiQuotaStatus => {
  const value = toFiniteToken(available)
  if (value <= 0) {
    return 'exhausted'
  }
  if (value <= AI_QUOTA_LOW_THRESHOLD) {
    return 'low'
  }
  return 'plenty'
}

export const addTokenStat = (input?: number, output?: number, cache?: number) =>
  toFiniteToken(input) + toFiniteToken(output) + toFiniteToken(cache)

export const parseStatisticsData = (data: unknown): TokenStatisticsRow[] => {
  if (data == null) {
    return []
  }
  if (Array.isArray(data)) {
    return data as TokenStatisticsRow[]
  }
  return (data as { itemList?: TokenStatisticsRow[] }).itemList ?? []
}

export const toDurationKey = (date: Date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}${month}${day}`
}

export const buildLast7Days = (rows: TokenStatisticsRow[], now = new Date()): DailyUsage[] => {
  const byDuration = new Map<string, number>()
  for (const row of rows) {
    if (!row.duration) {
      continue
    }
    const tokens = addTokenStat(row.inputTokenCount, row.outputTokenCount, row.cacheTokenCount)
    byDuration.set(row.duration, (byDuration.get(row.duration) ?? 0) + tokens)
  }
  const days: DailyUsage[] = []
  for (let offset = AI_USAGE_DAY_COUNT - 1; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
    const duration = toDurationKey(date)
    days.push({
      duration,
      tokens: byDuration.get(duration) ?? 0,
      date,
    })
  }
  return days
}

export const fetchTokenStatistics = async (apiClient: IApiClient): Promise<TokenStatisticsRow[]> => {
  const result = asApiResult<TokenStatisticsRow[] | { itemList?: TokenStatisticsRow[] }>(
    await apiClient.get(
      '/reader/ai/TokenStatistics',
      { type: 'day', mode: 'aggregation', days: AI_USAGE_DAY_COUNT },
      true,
    ),
  )
  if (!result?.success) {
    throw new Error(result?.description || result?.message || 'Could not load AI usage')
  }
  return parseStatisticsData(result.data)
}

export const refreshAvailableAiTokenCount = async (apiClient: IApiClient, account: IAccount) => {
  const result = asApiResult<User>(await apiClient.get('/reader/ai/tokeninfo', {}, true))
  if (!result?.success) {
    throw new Error(result?.description || result?.message || 'Could not load AI usage')
  }
  const remoteUser = parseUser(result.data)
  const localUser = await account.getUser()
  if (!remoteUser || !localUser) {
    return localUser?.availableAITokenCount
  }
  localUser.availableAITokenCount = remoteUser.availableAITokenCount
  await account.saveUser(localUser, false)
  return localUser.availableAITokenCount
}
