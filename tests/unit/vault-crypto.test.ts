import { webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { MAIN_SHELF_ID } from '@/bookshelf/types'
import { decryptBytes, encryptBytes } from '@/crypto/aesGcm'
import { deriveAesKey } from '@/crypto/hkdf'
import { testArgonParams, VERIFIER_PLAINTEXT } from '@/crypto/types'
import { VaultCrypto } from '@/crypto/vaultCrypto'

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
}

const PASSWORD = 'correct-horse'
const WRONG_PASSWORD = 'wrong-password'
const PATTERN = '0125'

describe('VaultCrypto', () => {
  const cryptoApi = new VaultCrypto()

  it('unlocks a newly created vault with the correct password', async () => {
    const created = await cryptoApi.createVault(PASSWORD, testArgonParams)
    const unlocked = await cryptoApi.unlock(PASSWORD, created.meta)

    expect(unlocked.dekBytes).toEqual(created.dekBytes)
    expect(created.meta.kdf).toBe('argon2id')
    expect(VERIFIER_PLAINTEXT).toBe('keepcape-verifier-v1')
  })

  it('rejects a wrong password', async () => {
    const created = await cryptoApi.createVault(PASSWORD, testArgonParams)

    await expect(cryptoApi.unlock(WRONG_PASSWORD, created.meta)).rejects.toThrow('INVALID_PASSWORD')
  })

  it('wraps and unwraps the master dek', async () => {
    const created = await cryptoApi.createVault(PASSWORD, testArgonParams)
    const wrapped = await cryptoApi.wrapDek(PATTERN, created.dekBytes, testArgonParams)
    const unwrapped = await cryptoApi.unwrapDek(PATTERN, wrapped)

    expect(unwrapped.dekBytes).toEqual(created.dekBytes)
    await expect(cryptoApi.unwrapDek('9999', wrapped)).rejects.toThrow('INVALID_PASSWORD')
  })

  it('round-trips JSON payloads', async () => {
    const created = await cryptoApi.createVault(PASSWORD, testArgonParams)
    const payload = { title: '秘密书名', marks: 3 }
    const packed = await cryptoApi.encryptJson(created.dek, payload)

    expect(packed.ciphertext).not.toContain('秘密书名')
    await expect(cryptoApi.decryptJson(created.dek, packed.ciphertext, packed.nonce)).resolves.toEqual(
      payload,
    )
  })

  it('derives a usable AES key from the master dek', async () => {
    const created = await cryptoApi.createVault(PASSWORD, testArgonParams)
    const catalogKey = await deriveAesKey(created.dekBytes, MAIN_SHELF_ID)
    const fileKey = await deriveAesKey(created.dekBytes, 'book-simple-id')
    const packed = await encryptBytes(catalogKey, new TextEncoder().encode('catalog'))

    expect(new TextDecoder().decode(await decryptBytes(catalogKey, packed.ciphertext, packed.nonce))).toBe(
      'catalog',
    )
    await expect(decryptBytes(fileKey, packed.ciphertext, packed.nonce)).rejects.toThrow()
  })
})
