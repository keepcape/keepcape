import { decryptBytes, encryptBytes, generateDekBytes, generateSalt, importAesKey } from './aesGcm'
import { base64ToBytes, bytesToBase64, bytesToText, textToBytes } from './encoding'
import { deriveKekBytes } from './kdf'
import {
  VERIFIER_PLAINTEXT,
  defaultArgonParams,
  type ArgonParams,
  type VaultMetaRecord,
  type WrappedDekRecord,
} from './types'

export type CreatedVault = {
  meta: VaultMetaRecord
  dek: CryptoKey
  dekBytes: Uint8Array
}

export type UnlockedVault = {
  dek: CryptoKey
  dekBytes: Uint8Array
}

export interface IVaultCrypto {
  createVault: (password: string, argonParams?: ArgonParams) => Promise<CreatedVault>
  unlock: (password: string, meta: VaultMetaRecord) => Promise<UnlockedVault>
  sealDek: (password: string, dekBytes: Uint8Array, argonParams?: ArgonParams) => Promise<VaultMetaRecord>
  wrapDek: (secret: string, dekBytes: Uint8Array, argonParams?: ArgonParams) => Promise<WrappedDekRecord>
  unwrapDek: (secret: string, wrapped: WrappedDekRecord) => Promise<UnlockedVault>
  encryptJson: <T>(dek: CryptoKey, value: T) => Promise<{ ciphertext: string; nonce: string }>
  decryptJson: <T>(dek: CryptoKey, ciphertext: string, nonce: string) => Promise<T>
}

export class VaultCrypto implements IVaultCrypto {
  createVault = async (
    password: string,
    argonParams: ArgonParams = defaultArgonParams,
  ): Promise<CreatedVault> => {
    const salt = generateSalt()
    const dekBytes = generateDekBytes()
    const kek = await importAesKey(await deriveKekBytes(password, salt, argonParams))
    const dek = await importAesKey(dekBytes)
    const wrapped = await encryptBytes(kek, dekBytes)
    const verifier = await encryptBytes(kek, textToBytes(VERIFIER_PLAINTEXT))

    return {
      dek,
      dekBytes,
      meta: {
        id: 'default',
        kdf: 'argon2id',
        salt: bytesToBase64(salt),
        argonParams,
        wrappedDek: wrapped.ciphertext,
        wrappedDekNonce: wrapped.nonce,
        verifier: verifier.ciphertext,
        verifierNonce: verifier.nonce,
        createdAt: Date.now(),
      },
    }
  }

  unlock = async (password: string, meta: VaultMetaRecord) => {
    const kek = await importAesKey(
      await deriveKekBytes(password, base64ToBytes(meta.salt), meta.argonParams),
    )

    try {
      const verifierBytes = await decryptBytes(kek, meta.verifier, meta.verifierNonce)
      if (bytesToText(verifierBytes) !== VERIFIER_PLAINTEXT) {
        throw new Error('INVALID_PASSWORD')
      }
    } catch {
      throw new Error('INVALID_PASSWORD')
    }

    const dekBytes = await decryptBytes(kek, meta.wrappedDek, meta.wrappedDekNonce)
    return {
      dek: await importAesKey(dekBytes),
      dekBytes,
    }
  }

  sealDek = async (
    password: string,
    dekBytes: Uint8Array,
    argonParams: ArgonParams = defaultArgonParams,
  ): Promise<VaultMetaRecord> => {
    const salt = generateSalt()
    const kek = await importAesKey(await deriveKekBytes(password, salt, argonParams))
    const wrapped = await encryptBytes(kek, dekBytes)
    const verifier = await encryptBytes(kek, textToBytes(VERIFIER_PLAINTEXT))
    return {
      id: 'default',
      kdf: 'argon2id',
      salt: bytesToBase64(salt),
      argonParams,
      wrappedDek: wrapped.ciphertext,
      wrappedDekNonce: wrapped.nonce,
      verifier: verifier.ciphertext,
      verifierNonce: verifier.nonce,
      createdAt: Date.now(),
    }
  }

  wrapDek = async (
    secret: string,
    dekBytes: Uint8Array,
    argonParams: ArgonParams = defaultArgonParams,
  ): Promise<WrappedDekRecord> => {
    const salt = generateSalt()
    const kek = await importAesKey(await deriveKekBytes(secret, salt, argonParams))
    const wrapped = await encryptBytes(kek, dekBytes)
    return {
      kdf: 'argon2id',
      salt: bytesToBase64(salt),
      argonParams: { ...argonParams },
      ciphertext: wrapped.ciphertext,
      nonce: wrapped.nonce,
    }
  }

  unwrapDek = async (secret: string, wrapped: WrappedDekRecord) => {
    try {
      const kek = await importAesKey(
        await deriveKekBytes(secret, base64ToBytes(wrapped.salt), wrapped.argonParams),
      )
      const dekBytes = await decryptBytes(kek, wrapped.ciphertext, wrapped.nonce)
      return {
        dek: await importAesKey(dekBytes),
        dekBytes,
      }
    } catch {
      throw new Error('INVALID_PASSWORD')
    }
  }

  encryptJson = async <T>(dek: CryptoKey, value: T) =>
    encryptBytes(dek, textToBytes(JSON.stringify(value)))

  decryptJson = async <T>(dek: CryptoKey, ciphertext: string, nonce: string) => {
    const bytes = await decryptBytes(dek, ciphertext, nonce)
    return JSON.parse(bytesToText(bytes)) as T
  }
}
