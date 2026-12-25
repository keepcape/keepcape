export type ArgonParams = {
  memorySize: number
  iterations: number
  parallelism: number
}

export type WrappedDekRecord = {
  kdf: 'argon2id'
  salt: string
  argonParams: ArgonParams
  ciphertext: string
  nonce: string
}

export type VaultMetaRecord = {
  id: 'default'
  kdf: 'argon2id'
  salt: string
  argonParams: ArgonParams
  wrappedDek: string
  wrappedDekNonce: string
  verifier: string
  verifierNonce: string
  createdAt: number
}

export const defaultArgonParams: ArgonParams = {
  memorySize: 19456,
  iterations: 2,
  parallelism: 1,
}

export const testArgonParams: ArgonParams = {
  memorySize: 1024,
  iterations: 1,
  parallelism: 1,
}

export const VERIFIER_PLAINTEXT = 'keepcape-verifier-v1'
