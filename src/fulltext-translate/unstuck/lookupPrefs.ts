import { getHostContext, hasHostContext } from '@/hostContext'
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
  const store = kv ?? (hasHostContext() ? getHostContext().storage.kv : undefined)
  if (!store) {
    return { detail: 'brief' }
  }
  return asPrefs(await store.get<LookupWordPrefs>(LOOKUP_WORD_PREFS_TABLE, LOOKUP_WORD_PREFS_KEY))
}

export const saveLookupWordPrefs = async (
  prefs: LookupWordPrefs,
  kv?: IKVStorage,
): Promise<LookupWordPrefs> => {
  const next = asPrefs(prefs)
  const store = kv ?? (hasHostContext() ? getHostContext().storage.kv : undefined)
  if (store) {
    await store.set(LOOKUP_WORD_PREFS_TABLE, LOOKUP_WORD_PREFS_KEY, next)
  }
  return next
}
