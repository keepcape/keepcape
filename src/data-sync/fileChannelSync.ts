import type { IFileStorage } from './sync-source'
import type { DeletedDataStorage } from '@/cloud/DeletedDataStorage'
import type { ISyncTableRegistry } from './ISyncTableRegistry'
import {
  createFileSyncChannelState,
  emptyFileSyncCursor,
  type FileSyncCursor,
  type IFileSyncStateStorage,
} from './IFileSyncStateStorage'
import type { SyncChannelKind } from './channelSyncMeta'
import { itemPath, tableIndexPath, tablesStampPath } from './syncPaths'
import {
  createSyncRecordJson,
  parseSyncRecordJson,
  type SyncRecordJson,
} from './syncRecordJson'

type TableIndex = {
  entries: { key: string; updatedAt: number; deleted?: boolean }[]
}

type TableStamps = {
  tables: Record<string, number>
}

export type FileChannelSyncDeps = {
  channelId: string
  kind?: SyncChannelKind
  ownerId: string
  files: IFileStorage
  stateStorage: IFileSyncStateStorage
  registry: ISyncTableRegistry
  deletedDataStorage: DeletedDataStorage
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const rowId = (tableName: string, key: string) => `${tableName}\0${key}`

const bytesFromStream = async (body: ReadableStream<Uint8Array>) => {
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    if (value) {
      chunks.push(value)
      length += value.byteLength
    }
  }
  const out = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

const streamOf = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start: (controller) => {
      if (bytes.byteLength > 0) {
        controller.enqueue(bytes)
      }
      controller.close()
    },
  })

const readJson = async (files: IFileStorage, path: string): Promise<unknown> => {
  const body = await files.downloadFile(path)
  if (!body) {
    return undefined
  }
  const text = decoder.decode(await bytesFromStream(body))
  if (!text.trim()) {
    return undefined
  }
  return JSON.parse(text) as unknown
}

const writeJson = async (files: IFileStorage, path: string, value: unknown) => {
  const bytes = encoder.encode(JSON.stringify(value))
  await files.uploadFile(path, streamOf(bytes), bytes.byteLength)
}

const readCursor = async (deps: FileChannelSyncDeps): Promise<FileSyncCursor> => {
  const stored = await deps.stateStorage.getChannel(deps.channelId)
  return {
    tables: stored?.cursor.tables ?? {},
    rows: stored?.cursor.rows ?? {},
  }
}

const writeCursor = async (deps: FileChannelSyncDeps, cursor: FileSyncCursor) => {
  const stored = await deps.stateStorage.getChannel(deps.channelId)
  const next = stored ?? createFileSyncChannelState(deps.channelId, deps.kind ?? 'webdav')
  await deps.stateStorage.setChannel({
    ...next,
    cursor: {
      tables: { ...cursor.tables },
      rows: { ...cursor.rows },
    },
  })
}

const rowUpdatedAt = (value: unknown) => {
  if (!value || typeof value !== 'object') {
    return Date.now()
  }
  const updatedAt = (value as { updatedAt?: number }).updatedAt
  return typeof updatedAt === 'number' ? updatedAt : Date.now()
}

const isRowDirty = (updatedAt: number, cursor: FileSyncCursor, tableName: string, key: string) => {
  const known = cursor.rows[rowId(tableName, key)]
  return !known || updatedAt > known.updatedAt
}

const recordFromStored = (tableName: string, key: string, stored: unknown, updatedAt: number): SyncRecordJson | undefined => {
  const parsed = parseSyncRecordJson(stored, { tableName, key, updatedAt })
  if (!parsed) {
    return undefined
  }
  if (parsed.kind === 'envelope') {
    return parsed.record
  }
  return createSyncRecordJson({
    tableName,
    key,
    payload: parsed.payload,
    updatedAt,
  })
}

const recordOf = async (
  deps: FileChannelSyncDeps,
  tableName: string,
  key: string,
  value: unknown,
): Promise<SyncRecordJson | undefined> => {
  const driver = deps.registry.get(tableName)
  if (!driver) {
    return undefined
  }
  const prepared = driver.preparePush ? await driver.preparePush(deps.channelId, key, value) : value
  const payload = await driver.toPayload(key, prepared, deps.channelId)
  if (payload === undefined || payload === null) {
    return undefined
  }
  return createSyncRecordJson({
    tableName,
    key,
    payload,
    updatedAt: rowUpdatedAt(value),
  })
}

const pendingDeletes = async (deps: FileChannelSyncDeps, tableName: string) =>
  new Set(await deps.deletedDataStorage.listKeys(tableName))

const listOutgoing = async (deps: FileChannelSyncDeps, cursor: FileSyncCursor) => {
  const outgoing: SyncRecordJson[] = []
  for (const tableName of deps.registry.listNames()) {
    const table = deps.registry.get(tableName)
    if (!table) {
      continue
    }
    const rows = await table.list(deps.ownerId)
    for (const [key, value] of rows) {
      if (!isRowDirty(rowUpdatedAt(value), cursor, tableName, key)) {
        continue
      }
      const record = await recordOf(deps, tableName, key, value)
      if (record) {
        outgoing.push(record)
      }
    }
    const deletedKeys = await deps.deletedDataStorage.listKeys(tableName)
    for (const key of deletedKeys) {
      outgoing.push(createSyncRecordJson({ tableName, key, deleted: true }))
    }
  }
  return outgoing
}

const applyRecords = async (deps: FileChannelSyncDeps, records: SyncRecordJson[], cursor: FileSyncCursor) => {
  const tombstones = new Map<string, Set<string>>()
  const hasPendingDelete = async (tableName: string, key: string) => {
    let keys = tombstones.get(tableName)
    if (!keys) {
      keys = await pendingDeletes(deps, tableName)
      tombstones.set(tableName, keys)
    }
    return keys.has(key)
  }

  for (const record of records) {
    const driver = deps.registry.get(record.tableName)
    if (!driver) {
      continue
    }
    if (record.deleted) {
      await driver.delete(deps.ownerId, record.key, 'server')
      continue
    }
    if (await hasPendingDelete(record.tableName, record.key)) {
      continue
    }
    const current = await driver.get(deps.ownerId, record.key)
    const localUpdatedAt = current === undefined ? undefined : rowUpdatedAt(current)
    const localDirty = localUpdatedAt !== undefined && isRowDirty(localUpdatedAt, cursor, record.tableName, record.key)
    if (localDirty && localUpdatedAt !== undefined && localUpdatedAt > record.updatedAt) {
      continue
    }
    const next = await driver.fromPayload(record.key, record.payload)
    if (!next || !next.value || typeof next.value !== 'object') {
      continue
    }
    const value = next.value as { updatedAt?: number }
    value.updatedAt = record.updatedAt
    await driver.set(deps.ownerId, next.key, value, 'server')
  }
}

const mergeIncoming = (records: SyncRecordJson[]) => {
  const byKey = new Map<string, SyncRecordJson>()
  for (const record of records) {
    const id = rowId(record.tableName, record.key)
    const current = byKey.get(id)
    if (!current || record.updatedAt >= current.updatedAt) {
      byKey.set(id, record)
    }
  }
  return [...byKey.values()]
}

const pullTable = async (deps: FileChannelSyncDeps, tableName: string, cursor: FileSyncCursor) => {
  const incoming: SyncRecordJson[] = []
  const itemIndex = ((await readJson(deps.files, tableIndexPath(tableName))) as TableIndex | undefined) ?? { entries: [] }
  for (const entry of itemIndex.entries) {
    const known = cursor.rows[rowId(tableName, entry.key)]
    if (known && entry.updatedAt <= known.updatedAt) {
      continue
    }
    if (entry.deleted) {
      incoming.push(createSyncRecordJson({
        tableName,
        key: entry.key,
        updatedAt: entry.updatedAt,
        deleted: true,
      }))
      continue
    }
    const stored = await readJson(deps.files, itemPath(tableName, entry.key))
    const record = stored === undefined ? undefined : recordFromStored(tableName, entry.key, stored, entry.updatedAt)
    if (record) {
      incoming.push(record)
    }
  }
  return incoming
}

const pushTable = async (deps: FileChannelSyncDeps, tableName: string, records: SyncRecordJson[]) => {
  const itemIndex = ((await readJson(deps.files, tableIndexPath(tableName))) as TableIndex | undefined) ?? { entries: [] }
  const entries = new Map(itemIndex.entries.map((entry) => [entry.key, entry]))
  for (const record of records) {
    const path = itemPath(tableName, record.key)
    if (record.deleted) {
      await deps.files.deleteFile(path)
      entries.set(record.key, { key: record.key, updatedAt: record.updatedAt, deleted: true })
    } else {
      await writeJson(deps.files, path, record)
      entries.set(record.key, { key: record.key, updatedAt: record.updatedAt })
    }
  }
  await writeJson(deps.files, tableIndexPath(tableName), { entries: [...entries.values()] })
  const stamps = ((await readJson(deps.files, tablesStampPath)) as TableStamps | undefined) ?? { tables: {} }
  stamps.tables[tableName] = Date.now()
  await writeJson(deps.files, tablesStampPath, stamps)
}

/** Reader-owned file channel. Each row is one JSON file. */
export const syncFileChannel = async (deps: FileChannelSyncDeps) => {
  const cursor = await readCursor(deps)
  if (!cursor.tables) {
    Object.assign(cursor, emptyFileSyncCursor())
  }
  const stamps = ((await readJson(deps.files, tablesStampPath)) as TableStamps | undefined) ?? { tables: {} }
  const pulled: SyncRecordJson[] = []
  for (const [tableName, revisedAt] of Object.entries(stamps.tables)) {
    const local = cursor.tables[tableName]
    if (local && local.revisedAt === revisedAt) {
      continue
    }
    const incoming = await pullTable(deps, tableName, cursor)
    pulled.push(...incoming)
    cursor.tables[tableName] = { revisedAt }
    for (const record of incoming) {
      cursor.rows[rowId(record.tableName, record.key)] = { updatedAt: record.updatedAt }
    }
  }
  const incoming = mergeIncoming(pulled)
  if (incoming.length > 0) {
    await applyRecords(deps, incoming, cursor)
  }
  await writeCursor(deps, cursor)

  const outgoing = await listOutgoing(deps, cursor)
  const byTable = new Map<string, SyncRecordJson[]>()
  for (const record of outgoing) {
    const records = byTable.get(record.tableName) ?? []
    records.push(record)
    byTable.set(record.tableName, records)
  }
  for (const [tableName, records] of byTable) {
    await pushTable(deps, tableName, records)
    for (const record of records) {
      cursor.rows[rowId(record.tableName, record.key)] = { updatedAt: record.updatedAt }
    }
    const stampsAfter = ((await readJson(deps.files, tablesStampPath)) as TableStamps | undefined) ?? { tables: {} }
    cursor.tables[tableName] = {
      revisedAt: stampsAfter.tables[tableName] ?? Date.now(),
    }
    const deletedKeys = records.filter((record) => record.deleted).map((record) => record.key)
    if (deletedKeys.length > 0) {
      await deps.deletedDataStorage.deleteItems(tableName, deletedKeys)
    }
  }
  if (outgoing.length > 0) {
    await writeCursor(deps, cursor)
  }
}
