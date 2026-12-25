import { base64ToBytes, bytesToBase64 } from './encoding'

const AES_KEY_LENGTH = 256
const IV_LENGTH = 12

export const generateDekBytes = () => crypto.getRandomValues(new Uint8Array(32))

export const generateSalt = () => crypto.getRandomValues(new Uint8Array(16))

const asBufferSource = (bytes: Uint8Array): BufferSource =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

export const importAesKey = (raw: Uint8Array) =>
  crypto.subtle.importKey(
    'raw',
    asBufferSource(raw),
    { name: 'AES-GCM', length: AES_KEY_LENGTH },
    false,
    ['encrypt', 'decrypt'],
  )

export const encryptBytes = async (key: CryptoKey, plaintext: Uint8Array) => {
  const nonce = crypto.getRandomValues(new Uint8Array(IV_LENGTH))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    key,
    asBufferSource(plaintext),
  )
  return {
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
    nonce: bytesToBase64(nonce),
  }
}

export const decryptBytes = async (key: CryptoKey, ciphertext: string, nonce: string) => {
  const bytes = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: asBufferSource(base64ToBytes(nonce)) },
    key,
    asBufferSource(base64ToBytes(ciphertext)),
  )
  return new Uint8Array(bytes)
}
