const encoder = new TextEncoder()

const asBufferSource = (bytes: Uint8Array): BufferSource =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

export const deriveAesKey = async (masterBytes: Uint8Array, info: string) => {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    asBufferSource(masterBytes),
    'HKDF',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(),
      info: encoder.encode(info),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
