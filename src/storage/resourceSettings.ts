import type { FulltextTranslatePrefs } from '@/fulltext-translate/types'
import { TableNames } from '@/stores/TableNames'
import type { IKVStorage } from './IKVStorage'
import type { StorageOrigin } from './IStorage'

export const RESOURCE_SETTINGS_TABLE = TableNames.ResourceSettingsTableName

export type ResourceSyncSettings = {
  allowSync?: boolean
}

export type LongTextAnalysisSettings = {
  charCount: number
}

export type ResourceFlowSettings = {
  writingMode?: string
  direction?: string
}

export type LookupSpeakSettings = {
  voiceName: string
  lang: string
}

export type ResourceSettings = {
  simpleId?: string
  translation?: FulltextTranslatePrefs
  sync?: ResourceSyncSettings
  flow?: ResourceFlowSettings
  longTextAnalysis?: LongTextAnalysisSettings
  lookupSpeak?: LookupSpeakSettings
}

export type ResourceSettingsNode = 'translation' | 'sync' | 'flow' | 'longTextAnalysis' | 'lookupSpeak'

export type ResourceSettingsIds = {
  simpleId?: string
}

const SETTING_NODES: ResourceSettingsNode[] = ['translation', 'sync', 'flow', 'longTextAnalysis', 'lookupSpeak']

const trimId = (value?: string) => {
  const text = value?.trim()
  return text || undefined
}

export const normalizeResourceSettingsIds = (ids: ResourceSettingsIds): ResourceSettingsIds => ({
  simpleId: trimId(ids.simpleId),
})

const isSettingsRecord = (value: unknown): value is ResourceSettings =>
  !!value && typeof value === 'object' && !Array.isArray(value)

export const hasResourceSettingsNode = (value: ResourceSettings | undefined) =>
  !!value && SETTING_NODES.some((node) => value[node] != null)

const readRow = async (kv: IKVStorage, key?: string) => {
  if (!key) {
    return undefined
  }
  const stored = await kv.get<unknown>(RESOURCE_SETTINGS_TABLE, key)
  return isSettingsRecord(stored) ? stored : undefined
}

export const readResourceSettings = async (
  kv: IKVStorage,
  ids: ResourceSettingsIds,
): Promise<ResourceSettings | undefined> => {
  const { simpleId } = normalizeResourceSettingsIds(ids)
  if (!simpleId) {
    return undefined
  }
  const stored = await readRow(kv, simpleId)
  return hasResourceSettingsNode(stored) ? stored : undefined
}

const writeKey = async (
  kv: IKVStorage,
  simpleId: string,
  next: ResourceSettings,
  from?: StorageOrigin,
) => {
  if (!hasResourceSettingsNode(next)) {
    await kv.delete(RESOURCE_SETTINGS_TABLE, simpleId, from)
    return
  }
  await kv.set(RESOURCE_SETTINGS_TABLE, simpleId, { ...next, simpleId }, from)
}

/** Replace one node. Other nodes on the same book stay as they are. */
export const patchResourceSettings = async <K extends ResourceSettingsNode>(
  kv: IKVStorage,
  ids: ResourceSettingsIds,
  node: K,
  value: ResourceSettings[K] | undefined,
  from?: StorageOrigin,
): Promise<void> => {
  const { simpleId } = normalizeResourceSettingsIds(ids)
  if (!simpleId) {
    return
  }
  const current = (await readResourceSettings(kv, { simpleId })) ?? {}
  const next: ResourceSettings = {
    ...current,
    simpleId,
  }
  if (value == null) {
    delete next[node]
  } else {
    next[node] = value
  }
  await writeKey(kv, simpleId, next, from)
}

export const deleteResourceSettings = async (kv: IKVStorage, ids: ResourceSettingsIds) => {
  const { simpleId } = normalizeResourceSettingsIds(ids)
  if (simpleId) {
    await kv.delete(RESOURCE_SETTINGS_TABLE, simpleId)
  }
}

export const indexAllowSync = async (kv: IKVStorage) => {
  const all = await kv.getAll<ResourceSettings>(RESOURCE_SETTINGS_TABLE)
  const map = new Map<string, boolean>()
  for (const [key, value] of all) {
    if (!isSettingsRecord(value)) {
      continue
    }
    const flag = value.sync?.allowSync
    if (flag !== true && flag !== false) {
      continue
    }
    map.set(key, flag)
    if (value.simpleId) {
      map.set(value.simpleId, flag)
    }
  }
  return map
}

export const lookupAllowSync = (index: Map<string, boolean>, simpleId?: string) => {
  const local = trimId(simpleId)
  if (local && index.has(local)) {
    return index.get(local)
  }
  return undefined
}
