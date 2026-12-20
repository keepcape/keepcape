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
  if (!kv) {
    return { detail: 'brief' }
  }
  return asPrefs(await kv.get<ExplainPassagePrefs>(EXPLAIN_PASSAGE_PREFS_TABLE, EXPLAIN_PASSAGE_PREFS_KEY))
}

export const saveExplainPassagePrefs = async (
  kv: IKVStorage | undefined,
  prefs: ExplainPassagePrefs,
): Promise<ExplainPassagePrefs> => {
  const next = asPrefs(prefs)
  if (kv) {
    await kv.set(EXPLAIN_PASSAGE_PREFS_TABLE, EXPLAIN_PASSAGE_PREFS_KEY, next)
  }
  return next
}
