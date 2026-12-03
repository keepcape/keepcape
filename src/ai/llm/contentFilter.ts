import { getHostContext, hasHostContext } from '@/hostContext'

const BLOCKED_FINISH_REASONS = new Set([
  'content_filter',
  'sensitive',
  'safety',
  'recitation',
  'blocklist',
  'prohibited_content',
  'spii',
  'image_safety',
  'image_prohibited_content',
  'content_filtered',
  'guardrail_intervened',
  'refusal',
])

const CONTENT_FILTER_FALLBACK = 'The request was rejected because it was considered high risk'

export const isBlockedFinishReason = (reason: string | null | undefined) => {
  if (!reason) {
    return false
  }
  const normalized = reason.trim().toLowerCase().replace(/[\s-]+/g, '_')
  return BLOCKED_FINISH_REASONS.has(normalized)
}

export const blockedContentMessage = () => {
  if (!hasHostContext()) {
    return CONTENT_FILTER_FALLBACK
  }
  return getHostContext().locale.getText('reader.aiContentFiltered', CONTENT_FILTER_FALLBACK)
}
