import { AppConstants } from '@/AppConstants'
import { KeepcapeDatabase, type SignKeyRow } from '@/storage/KeepcapeDatabase'

const RECORD_ID = 'device'
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' } as const

export const SIGN_ALG = 'ecdsa-p256-sha256'

export type DeviceSignMaterial = {
  alg: typeof SIGN_ALG
  publicKeySpki: string
  sign: (query: string) => Promise<string>
}

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}

const base64ToBytes = (value: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

const requireSubtle = (): SubtleCrypto => {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) {
    throw new Error('WebCrypto is unavailable; cannot sign API requests.')
  }
  return subtle
}

const createStoredKey = async (): Promise<SignKeyRow> => {
  const subtle = requireSubtle()
  const pair = await subtle.generateKey(ECDSA, true, ['sign', 'verify'])
  const spki = await subtle.exportKey('spki', pair.publicKey)
  const pkcs8 = await subtle.exportKey('pkcs8', pair.privateKey)
  return {
    id: RECORD_ID,
    privateKeyPkcs8: bytesToBase64(new Uint8Array(pkcs8)),
    publicKeySpki: bytesToBase64(new Uint8Array(spki)),
  }
}

const importSigningKey = (privateKeyPkcs8: string) =>
  requireSubtle().importKey('pkcs8', base64ToBytes(privateKeyPkcs8), ECDSA, false, ['sign'])

const signQuery = async (privateKey: CryptoKey, query: string): Promise<string> => {
  const signature = await requireSubtle().sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(query),
  )
  return bytesToBase64(new Uint8Array(signature))
}

const readOrCreateSignKey = async (): Promise<SignKeyRow> => {
  const db = new KeepcapeDatabase(AppConstants.dbName)
  try {
    const stored = await db.deviceSignKeys.get(RECORD_ID)
    if (stored) {
      return stored
    }
    const created = await createStoredKey()
    await db.deviceSignKeys.put(created)
    return created
  } finally {
    db.close()
  }
}

let materialPromise: Promise<DeviceSignMaterial> | null = null

/** Ordinal key order, excluding the signature field. Matches the API verifier. */
export const canonicalSignQuery = (parameters: Record<string, unknown>): string => {
  const keys = Object.keys(parameters).filter((key) => key.toLowerCase() !== 'x_public_token')
  keys.sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
  return keys.map((key) => `${key}=${parameters[key] ?? ''}`).join('')
}

/**
 * Per-install ECDSA P-256 key stored in the business database.
 * IndexedDB keeps the PKCS#8 text. The CryptoKey exists only in memory, so
 * WebKit does not create a login-keychain master key.
 * The same promise is shared so concurrent requests do not create two keys.
 */
export const ensureDeviceSignMaterial = (): Promise<DeviceSignMaterial> => {
  if (materialPromise === null) {
    materialPromise = (async () => {
      const stored = await readOrCreateSignKey()
      if (!stored.privateKeyPkcs8 || !stored.publicKeySpki) {
        throw new Error('Stored device signing key is incomplete.')
      }
      const privateKey = await importSigningKey(stored.privateKeyPkcs8)
      const material: DeviceSignMaterial = {
        alg: SIGN_ALG,
        publicKeySpki: stored.publicKeySpki,
        sign: (query: string) => signQuery(privateKey, query),
      }
      return material
    })().catch((error: unknown) => {
      materialPromise = null
      throw error
    })
  }
  return materialPromise
}
