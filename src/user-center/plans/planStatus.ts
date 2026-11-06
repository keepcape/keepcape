import { formatFileSize } from '@foxycape/core/kernal/common/data'
import type { User } from '@/user/types'
import { formatTokenAmount } from '../aiUsage'
import { resolveUserPlanTier, type UserPlanTier } from './planTypes'

export const getPlanExpiry = (user?: User) => {
  const raw = user?.vipState?.endTime as Date | string | undefined
  if (raw == null || raw === '') {
    return undefined
  }
  const date = raw instanceof Date ? raw : new Date(raw)
  if (Number.isNaN(date.getTime())) {
    return undefined
  }
  return date
}

export const formatPlanExpiry = (user: User | undefined, language: string) => {
  const date = getPlanExpiry(user)
  if (!date) {
    return ''
  }
  return date.toLocaleDateString(language)
}

export const formatPlanStorage = (user?: User) => {
  const used = user?.currentFileLength ?? 0
  const max = user?.maxFileLength ?? 0
  if (!Number.isFinite(used) || !Number.isFinite(max) || max < 0) {
    return ''
  }
  return `${formatFileSize(used ?? 0)} / ${formatFileSize(max)}`
}

export const PLAN_BUY_HIGHLIGHT_TOKEN_THRESHOLD = 10_000

export const formatPlanTokens = (user?: User) => {
  const count = user?.availableAITokenCount
  if (count == null || !Number.isFinite(count)) {
    return ''
  }
  return formatTokenAmount(count)
}

export const isPlanBuyHighlighted = (user?: User) => {
  const count = user?.availableAITokenCount
  return count != null && Number.isFinite(count) && count <= PLAN_BUY_HIGHLIGHT_TOKEN_THRESHOLD
}

export const readPlanStatus = (user?: User) => {
  const tier: UserPlanTier = resolveUserPlanTier(user)
  return {
    tier,
    hasSubscription: tier !== 'none',
    expiresAt: getPlanExpiry(user),
    storageLabel: formatPlanStorage(user),
    tokenLabel: formatPlanTokens(user),
    isBuyHighlighted: isPlanBuyHighlighted(user),
  }
}
