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
  const privateKey = await subtle.importKey('pkcs8', pkcs8, ECDSA, false, ['sign'])
  return {
    id: RECORD_ID,
    privateKey,
    publicKeySpki: bytesToBase64(new Uint8Array(spki)),
  }
}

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
    const stored = await db.signKeys.get(RECORD_ID)
    if (stored) {
      return stored
    }
    const created = await createStoredKey()
    await db.signKeys.put(created)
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
 * The private key stays in IndexedDB and is not extractable.
 * The same promise is shared so concurrent requests do not create two keys.
 */
export const ensureDeviceSignMaterial = (): Promise<DeviceSignMaterial> => {
  if (materialPromise === null) {
    materialPromise = (async () => {
      const stored = await readOrCreateSignKey()
      if (!stored.privateKey || !stored.publicKeySpki) {
        throw new Error('Stored device signing key is incomplete.')
      }
      const material: DeviceSignMaterial = {
        alg: SIGN_ALG,
        publicKeySpki: stored.publicKeySpki,
        sign: (query: string) => signQuery(stored.privateKey, query),
      }
      return material
    })().catch((error: unknown) => {
      materialPromise = null
      throw error
    })
  }
  return materialPromise
}
