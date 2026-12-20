import type { IKVStorage } from '@/storage/IKVStorage'
import type { LookupWordDetail } from './lookupWord'

export const LOOKUP_WORD_PREFS_TABLE = 'lookup-word-prefs'
export const LOOKUP_WORD_PREFS_KEY = 'default'

export type LookupWordPrefs = {
  detail: LookupWordDetail
}

const isDetail = (value: unknown): value is LookupWordDetail =>
  value === 'brief' || value === 'detailed'

const asPrefs = (value: unknown): LookupWordPrefs => {
  if (!value || typeof value !== 'object') {
    return { detail: 'brief' }
  }
  const detail = (value as { detail?: unknown }).detail
  return { detail: isDetail(detail) ? detail : 'brief' }
}

export const loadLookupWordPrefs = async (kv?: IKVStorage): Promise<LookupWordPrefs> => {
  if (!kv) {
    return { detail: 'brief' }
  }
  return asPrefs(await kv.get<LookupWordPrefs>(LOOKUP_WORD_PREFS_TABLE, LOOKUP_WORD_PREFS_KEY))
}

export const saveLookupWordPrefs = async (
  kv: IKVStorage | undefined,
  prefs: LookupWordPrefs,
): Promise<LookupWordPrefs> => {
  const next = asPrefs(prefs)
  if (kv) {
    await kv.set(LOOKUP_WORD_PREFS_TABLE, LOOKUP_WORD_PREFS_KEY, next)
  }
  return next
}
