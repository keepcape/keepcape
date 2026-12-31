import type { IFileStorage } from './sync-source'
import { packRecords, unpackRecords, type PackedRecord } from './packRecords'
import type { DeletedDataStorage } from '@/cloud/DeletedDataStorage'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { ISyncTableRegistry } from './ISyncTableRegistry'
import { isChannelDirty } from './channelSyncMeta'
import { itemPath, packIndexPath, packPath, tableIndexPath, tablesStampPath } from './syncPaths'

const PACK_THRESHOLD = 4

type FileCursor = {
  tables: Record<string, { revisedAt: number; seenPacks: string[] }>
  rows: Record<string, { updatedAt: number }>
}

type TableIndex = {
  entries: { key: string; updatedAt: number; deleted?: boolean }[]
}

type PackIndex = {
  packs: { id: string; path: string; from: number; to: number }[]
}

type TableStamps = {
  tables: Record<string, number>
}

export type FileChannelSyncDeps = {
  channelId: string
  ownerId: string
  files: IFileStorage
  kv: IKVStorage
  registry: ISyncTableRegistry
  deletedDataStorage: DeletedDataStorage
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const rowId = (table: string, key: string) => `${table}\0${key}`

const cursorTable = (channelId: string) => `file-sync:${channelId}`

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

const readJson = async <T>(files: IFileStorage, path: string): Promise<T | undefined> => {
  const body = await files.downloadFile(path)
  if (!body) {
    return undefined
  }
  const text = decoder.decode(await bytesFromStream(body))
  if (!text.trim()) {
    return undefined
  }
  return JSON.parse(text) as T
}

const writeJson = async (files: IFileStorage, path: string, value: unknown) => {
  const bytes = encoder.encode(JSON.stringify(value))
  await files.uploadFile(path, streamOf(bytes), bytes.byteLength)
}

const readCursor = async (kv: IKVStorage, channelId: string): Promise<FileCursor> =>
  (await kv.get<FileCursor>(cursorTable(channelId), 'cursor')) ?? { tables: {}, rows: {} }

const writeCursor = async (kv: IKVStorage, channelId: string, cursor: FileCursor) => {
  await kv.set(cursorTable(channelId), 'cursor', cursor)
}

const rowMeta = (value: unknown) => {
  if (!value || typeof value !== 'object') {
    return { updatedAt: Date.now(), syncedAtByChannel: {} as Record<string, number> }
  }
  const row = value as { updatedAt?: number; syncedAtByChannel?: Record<string, number> }
  return {
    updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : Date.now(),
    syncedAtByChannel: row.syncedAtByChannel ?? {},
  }
}

const recordOf = async (
  deps: FileChannelSyncDeps,
  tableName: string,
  key: string,
  value: unknown,
): Promise<PackedRecord | undefined> => {
  const driver = deps.registry.get(tableName)
  if (!driver) {
    return undefined
  }
  const payload = await driver.toPayload(key, value)
  if (payload === undefined) {
    return undefined
  }
  return {
    table: tableName,
    key,
    payload,
    updatedAt: rowMeta(value).updatedAt,
    deleted: false,
  }
}

const listOutgoing = async (deps: FileChannelSyncDeps) => {
  const outgoing: PackedRecord[] = []
  for (const tableName of deps.registry.listNames()) {
    const table = deps.registry.get(tableName)
    if (!table) {
      continue
    }
    const rows = await table.list(deps.ownerId)
    for (const [key, value] of rows) {
      const meta = rowMeta(value)
      if (!isChannelDirty({ updatedAt: meta.updatedAt, syncedAtByChannel: meta.syncedAtByChannel }, deps.channelId)) {
        continue
      }
      const record = await recordOf(deps, tableName, key, value)
      if (record) {
        outgoing.push(record)
      }
    }
    const deletedKeys = await deps.deletedDataStorage.listKeys(tableName)
    for (const key of deletedKeys) {
      outgoing.push({
        table: tableName,
        key,
        payload: undefined,
        updatedAt: Date.now(),
        deleted: true,
      })
    }
  }
  return outgoing
}

const applyRecords = async (deps: FileChannelSyncDeps, records: PackedRecord[]) => {
  for (const record of records) {
    const driver = deps.registry.get(record.table)
    if (!driver) {
      continue
    }
    const current = await driver.get(deps.ownerId, record.key)
    const local = current === undefined ? undefined : rowMeta(current)
    const localDirty = !!local && isChannelDirty(
      { updatedAt: local.updatedAt, syncedAtByChannel: local.syncedAtByChannel },
      deps.channelId,
    )
    if (localDirty && local && local.updatedAt > record.updatedAt) {
      continue
    }
    if (record.deleted) {
      await driver.delete(deps.ownerId, record.key, 'server')
      continue
    }
    const next = await driver.fromPayload(record.key, record.payload)
    if (!next || !next.value || typeof next.value !== 'object') {
      continue
    }
    const value = next.value as { updatedAt?: number; syncedAtByChannel?: Record<string, number> }
    value.updatedAt = record.updatedAt
    value.syncedAtByChannel = {
      ...(value.syncedAtByChannel ?? {}),
      [deps.channelId]: record.updatedAt,
    }
    await driver.set(deps.ownerId, next.key, value, 'server')
  }
}

const acknowledge = async (deps: FileChannelSyncDeps, records: PackedRecord[]) => {
  const deletedByTable = new Map<string, string[]>()
  for (const record of records) {
    if (record.deleted) {
      const keys = deletedByTable.get(record.table) ?? []
      keys.push(record.key)
      deletedByTable.set(record.table, keys)
      continue
    }
    const table = deps.registry.get(record.table)
    if (!table) {
      continue
    }
    const current = await table.get(deps.ownerId, record.key)
    if (!current || typeof current !== 'object') {
      continue
    }
    const value = current as { updatedAt?: number; syncedAtByChannel?: Record<string, number> }
    value.syncedAtByChannel = {
      ...(value.syncedAtByChannel ?? {}),
      [deps.channelId]: record.updatedAt,
    }
    await table.set(deps.ownerId, record.key, value, 'server')
  }
  for (const [tableName, keys] of deletedByTable) {
    await deps.deletedDataStorage.deleteItems(tableName, keys)
  }
}

const mergeIncoming = (records: PackedRecord[]) => {
  const byKey = new Map<string, PackedRecord>()
  for (const record of records) {
    const id = rowId(record.table, record.key)
    const current = byKey.get(id)
    if (!current || record.updatedAt >= current.updatedAt) {
      byKey.set(id, record)
    }
  }
  return [...byKey.values()]
}

const pullTable = async (deps: FileChannelSyncDeps, tableName: string, cursor: FileCursor) => {
  const incoming: PackedRecord[] = []
  const tableCursor = cursor.tables[tableName] ?? { revisedAt: 0, seenPacks: [] }
  const seenPacks = new Set(tableCursor.seenPacks)
  const packIndex = (await readJson<PackIndex>(deps.files, packIndexPath(tableName))) ?? { packs: [] }
  for (const pack of packIndex.packs) {
    if (seenPacks.has(pack.id)) {
      continue
    }
    const body = await deps.files.downloadFile(pack.path)
    if (!body) {
      continue
    }
    incoming.push(...(await unpackRecords(await bytesFromStream(body))))
    seenPacks.add(pack.id)
  }
  const itemIndex = (await readJson<TableIndex>(deps.files, tableIndexPath(tableName))) ?? { entries: [] }
  for (const entry of itemIndex.entries) {
    const known = cursor.rows[rowId(tableName, entry.key)]
    if (known && entry.updatedAt <= known.updatedAt) {
      continue
    }
    if (entry.deleted) {
      incoming.push({
        table: tableName,
        key: entry.key,
        payload: undefined,
        updatedAt: entry.updatedAt,
        deleted: true,
      })
      continue
    }
    const stored = await readJson<PackedRecord>(deps.files, itemPath(tableName, entry.key))
    if (stored) {
      incoming.push(stored)
    }
  }
  return { incoming, seenPacks: [...seenPacks] }
}

const pushTable = async (deps: FileChannelSyncDeps, tableName: string, records: PackedRecord[]) => {
  let packId: string | undefined
  if (records.length >= PACK_THRESHOLD) {
    const from = Math.min(...records.map((record) => record.updatedAt))
    const to = Math.max(...records.map((record) => record.updatedAt))
    packId = `${from}-${to}-${Date.now()}`
    const path = packPath(tableName, packId)
    const bytes = await packRecords(records)
    await deps.files.uploadFile(path, streamOf(bytes), bytes.byteLength)
    const packIndex = (await readJson<PackIndex>(deps.files, packIndexPath(tableName))) ?? { packs: [] }
    packIndex.packs.push({ id: packId, path, from, to })
    await writeJson(deps.files, packIndexPath(tableName), packIndex)
  } else {
    const itemIndex = (await readJson<TableIndex>(deps.files, tableIndexPath(tableName))) ?? { entries: [] }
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
  }
  const stamps = (await readJson<TableStamps>(deps.files, tablesStampPath)) ?? { tables: {} }
  stamps.tables[tableName] = Date.now()
  await writeJson(deps.files, tablesStampPath, stamps)
  return packId
}

/** Reader-owned file channel. Layout and packing stay in the app. */
export const syncFileChannel = async (deps: FileChannelSyncDeps) => {
  const cursor = await readCursor(deps.kv, deps.channelId)
  const stamps = (await readJson<TableStamps>(deps.files, tablesStampPath)) ?? { tables: {} }
  const pulled: PackedRecord[] = []
  for (const [tableName, revisedAt] of Object.entries(stamps.tables)) {
    const local = cursor.tables[tableName]
    if (local && local.revisedAt === revisedAt) {
      continue
    }
    const pulledTable = await pullTable(deps, tableName, cursor)
    pulled.push(...pulledTable.incoming)
    cursor.tables[tableName] = { revisedAt, seenPacks: pulledTable.seenPacks }
    for (const record of pulledTable.incoming) {
      cursor.rows[rowId(record.table, record.key)] = { updatedAt: record.updatedAt }
    }
  }
  const incoming = mergeIncoming(pulled)
  if (incoming.length > 0) {
    await applyRecords(deps, incoming)
  }
  await writeCursor(deps.kv, deps.channelId, cursor)

  const outgoing = await listOutgoing(deps)
  const byTable = new Map<string, PackedRecord[]>()
  for (const record of outgoing) {
    const records = byTable.get(record.table) ?? []
    records.push(record)
    byTable.set(record.table, records)
  }
  for (const [tableName, records] of byTable) {
    const packId = await pushTable(deps, tableName, records)
    for (const record of records) {
      cursor.rows[rowId(record.table, record.key)] = { updatedAt: record.updatedAt }
    }
    const stampsAfter = (await readJson<TableStamps>(deps.files, tablesStampPath)) ?? { tables: {} }
    const seenPacks = [...(cursor.tables[tableName]?.seenPacks ?? [])]
    if (packId && !seenPacks.includes(packId)) {
      seenPacks.push(packId)
    }
    cursor.tables[tableName] = {
      revisedAt: stampsAfter.tables[tableName] ?? Date.now(),
      seenPacks,
    }
  }
  if (outgoing.length > 0) {
    await acknowledge(deps, outgoing)
    await writeCursor(deps.kv, deps.channelId, cursor)
  }
}
