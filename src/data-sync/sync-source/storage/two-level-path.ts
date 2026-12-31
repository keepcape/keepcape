const digestHex = async (value: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** File bytes at `files/{two hex}/{digest}`. Callers may choose another path. */
export const filePath = async (id: string) => {
  const digest = await digestHex(id)
  return `files/${digest.slice(0, 2)}/${digest}`
}
