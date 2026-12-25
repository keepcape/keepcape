import { bytesToBase64, base64ToBytes, textToBytes } from '@/crypto/encoding'
import { deriveKekBytes } from '@/crypto/kdf'
import { defaultArgonParams, type ArgonParams, type WrappedDekRecord } from '@/crypto/types'

export const PRIMARY_NOTEBOOK_ID = 'primary'
export const KV_LOCK_PROFILES = 'lock-profiles'
export const KV_LOCKOUT = 'lock-attempt'
export const KV_LOCAL_DEK = 'local-dek'

export const MIN_PATTERN_LENGTH = 4
export const MIN_LOCK_TEXT_LENGTH = 4
export const MIN_ENCRYPTION_PASSWORD_LENGTH = 8

export type LockKind = 'pattern' | 'text'

export type LockVerifier = {
  salt: string
  verifier: string
  kdf?: 'argon2id'
  argonParams?: ArgonParams
}

export type LockProfile = {
  id: string
  notebookId: string
  text?: LockVerifier
  pattern?: LockVerifier
  wrappedDek?: WrappedDekRecord
  kind?: LockKind
  salt?: string
  verifier?: string
}

export const createNotebookId = () => crypto.randomUUID()

export const serializePattern = (dots: number[]) => dots.join('-')

export const isValidPattern = (dots: number[]) => {
  if (dots.length < MIN_PATTERN_LENGTH) {
    return false
  }
  const seen = new Set<number>()
  return dots.every((dot) => {
    if (!Number.isInteger(dot) || dot < 0 || dot > 8 || seen.has(dot)) {
      return false
    }
    seen.add(dot)
    return true
  })
}

const asBufferSource = (bytes: Uint8Array): BufferSource =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

export const hashLockSecret = async (salt: string, secret: string) => {
  const digest = await crypto.subtle.digest('SHA-256', asBufferSource(textToBytes(`${salt}\0${secret}`)))
  return bytesToBase64(new Uint8Array(digest))
}

export const createLockVerifier = async (
  secret: string,
  params: ArgonParams = defaultArgonParams,
): Promise<LockVerifier> => {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16))
  const digest = await deriveKekBytes(secret, saltBytes, params)
  return {
    salt: bytesToBase64(saltBytes),
    verifier: bytesToBase64(digest),
    kdf: 'argon2id',
    argonParams: { ...params },
  }
}

export const matchesVerifier = async (record: LockVerifier, secret: string) => {
  if (record.kdf === 'argon2id' && record.argonParams) {
    const digest = await deriveKekBytes(secret, base64ToBytes(record.salt), record.argonParams)
    return bytesToBase64(digest) === record.verifier
  }
  return (await hashLockSecret(record.salt, secret)) === record.verifier
}

export const profileHasPattern = (profile: LockProfile) =>
  Boolean(profile.pattern || (profile.kind === 'pattern' && profile.salt && profile.verifier))

export const collectProfileVerifiers = (profile: LockProfile) => {
  const items: { kind: LockKind; record: LockVerifier }[] = []
  if (profile.text) {
    items.push({ kind: 'text', record: profile.text })
  }
  if (profile.pattern) {
    items.push({ kind: 'pattern', record: profile.pattern })
  }
  if (profile.kind && profile.salt && profile.verifier) {
    items.push({ kind: profile.kind, record: { salt: profile.salt, verifier: profile.verifier } })
  }
  return items
}

export const profileMatchesSecret = async (profile: LockProfile, kind: LockKind, secret: string) => {
  for (const item of collectProfileVerifiers(profile)) {
    if (item.kind === kind && (await matchesVerifier(item.record, secret))) {
      return true
    }
  }
  return false
}

export const profileHasSecret = async (profile: LockProfile, secret: string) => {
  for (const item of collectProfileVerifiers(profile)) {
    if (await matchesVerifier(item.record, secret)) {
      return true
    }
  }
  return false
}

export const matchesLockSecret = async (profile: LockProfile, secret: string) =>
  profileHasSecret(profile, secret)
