import type { Entry, FileEntry } from '@zip.js/zip.js'
import { loadZip } from '@/zip/loadZip'

/** One packed row. The app owns zip layout and does not ask the storage library to pack. */
export type PackedRecord = {
  table: string
  key: string
  payload: unknown
  updatedAt: number
  deleted: boolean
}

const entryName = (record: PackedRecord) =>
  `${encodeURIComponent(record.table)}/${encodeURIComponent(record.key)}.json`

const isPackedRecord = (value: unknown): value is PackedRecord => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const record = value as Partial<PackedRecord>
  return (
    typeof record.table === 'string' &&
    record.table.length > 0 &&
    typeof record.key === 'string' &&
    record.key.length > 0 &&
    typeof record.updatedAt === 'number' &&
    Number.isFinite(record.updatedAt) &&
    typeof record.deleted === 'boolean'
  )
}

const isZipFile = (entry: Entry): entry is FileEntry => !entry.directory

const wireOf = (record: PackedRecord): PackedRecord => ({
  table: record.table,
  key: record.key,
  payload: record.deleted ? undefined : record.payload,
  updatedAt: record.updatedAt,
  deleted: record.deleted,
})

/** Pack records into one zip. Each entry is `{table}/{key}.json`. */
export const packRecords = async (records: PackedRecord[]): Promise<Uint8Array> => {
  const { TextReader, Uint8ArrayWriter, ZipWriter } = await loadZip()
  const writer = new ZipWriter(new Uint8ArrayWriter())
  try {
    for (const record of records) {
      await writer.add(entryName(record), new TextReader(JSON.stringify(wireOf(record))), { level: 9 })
    }
    return await writer.close()
  } catch (error) {
    await writer.close().catch(() => undefined)
    throw error
  }
}

/** Unpack a zip produced by {@link packRecords}. */
export const unpackRecords = async (bytes: Uint8Array): Promise<PackedRecord[]> => {
  const { TextWriter, Uint8ArrayReader, ZipReader } = await loadZip()
  const reader = new ZipReader(new Uint8ArrayReader(bytes))
  try {
    const entries = await reader.getEntries()
    const records: PackedRecord[] = []
    for (const entry of entries) {
      if (!isZipFile(entry)) {
        continue
      }
      const text = await entry.getData(new TextWriter())
      let parsed: unknown
      try {
        parsed = JSON.parse(text) as unknown
      } catch {
        throw new Error('Packed record is malformed')
      }
      if (!isPackedRecord(parsed)) {
        throw new Error('Packed record is malformed')
      }
      records.push(wireOf(parsed))
    }
    return records
  } finally {
    await reader.close()
  }
}
