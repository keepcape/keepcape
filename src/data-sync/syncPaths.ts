const digestHex = async (value: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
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

/** File bytes at `files/{two hex}/{digest}`. */
export const filePath = async (id: string) => {
  const digest = await digestHex(id)
  return `files/${digest.slice(0, 2)}/${digest}`
}

export const defaultSyncRoot = 'keepcape'
