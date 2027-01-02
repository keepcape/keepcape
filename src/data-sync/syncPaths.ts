const toHex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('')

const sha1Pattern = /^[0-9a-f]{40}$/

/** SHA-1 of file bytes, lowercase hex. */
export const sha1Hex = async (blob: Blob) => {
  const digest = await crypto.subtle.digest('SHA-1', await blob.arrayBuffer())
  return toHex(digest)
}

const contentPath = (folder: string, sha1: string) => {
  const digest = sha1.trim().toLowerCase()
  if (!sha1Pattern.test(digest)) {
    throw new Error('SHA-1 must be 40 hex characters')
  }
  return `${folder}/${digest.slice(0, 2)}/${digest}`
}

/** One path segment. A slash inside the name stays inside that segment. */
export const pathSegment = (value: string) => {
  const encoded = encodeURIComponent(value)
  if (!encoded || encoded === '.' || encoded === '..' || encoded === '_index') {
    throw new Error('Sync name must be one path segment')
  }
  return encoded
}

/** Record JSON at `metadata/{tableName}/{key}.json`. */
export const itemPath = (tableName: string, key: string) =>
  `metadata/${pathSegment(tableName)}/${pathSegment(key)}.json`

/** Per-table index at `metadata/{tableName}/_index.json`. */
export const tableIndexPath = (tableName: string) => `metadata/${pathSegment(tableName)}/_index.json`

/** Revision time of every table index. */
export const tablesStampPath = 'metadata/_tables.json'

/** File bytes at `files/{sha1 prefix}/{sha1}`. */
export const filePath = (sha1: string) => contentPath('files', sha1)

/** Cover bytes at `covers/{sha1 prefix}/{sha1}`. */
export const coverPath = (sha1: string) => contentPath('covers', sha1)

export const defaultSyncRoot = 'keepcape'

const storedPath = (folder: string, value: unknown) => {
  const path = typeof value === 'string' ? value.trim() : ''
  return new RegExp(`^${folder}/[0-9a-f]{2}/[0-9a-f]{40}$`).test(path) ? path : undefined
}

/** A valid stored book path, or undefined. */
export const asFilePath = (value: unknown) => storedPath('files', value)

/** A valid stored cover path, or undefined. */
export const asCoverPath = (value: unknown) => storedPath('covers', value)
