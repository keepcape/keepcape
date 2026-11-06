import { getHostContext, hasHostContext } from '@/hostContext'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { ExplainPassageDetail } from './explainPassage'

export const EXPLAIN_PASSAGE_PREFS_TABLE = 'explain-passage-prefs'
export const EXPLAIN_PASSAGE_PREFS_KEY = 'default'

export type ExplainPassagePrefs = {
  detail: ExplainPassageDetail
}

const isDetail = (value: unknown): value is ExplainPassageDetail =>
  value === 'brief' || value === 'detailed'

const asPrefs = (value: unknown): ExplainPassagePrefs => {
  if (!value || typeof value !== 'object') {
    return { detail: 'brief' }
  }
  const detail = (value as { detail?: unknown }).detail
  return { detail: isDetail(detail) ? detail : 'brief' }
}

export const loadExplainPassagePrefs = async (kv?: IKVStorage): Promise<ExplainPassagePrefs> => {
  const store = kv ?? (hasHostContext() ? getHostContext().storage.kv : undefined)
  if (!store) {
    return { detail: 'brief' }
  }
  return asPrefs(await store.get<ExplainPassagePrefs>(EXPLAIN_PASSAGE_PREFS_TABLE, EXPLAIN_PASSAGE_PREFS_KEY))
}

export const saveExplainPassagePrefs = async (
  prefs: ExplainPassagePrefs,
  kv?: IKVStorage,
): Promise<ExplainPassagePrefs> => {
  const next = asPrefs(prefs)
  const store = kv ?? (hasHostContext() ? getHostContext().storage.kv : undefined)
  if (store) {
    await store.set(EXPLAIN_PASSAGE_PREFS_TABLE, EXPLAIN_PASSAGE_PREFS_KEY, next)
  }
  return next
}
