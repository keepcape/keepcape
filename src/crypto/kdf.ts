import { argon2id } from 'hash-wasm'
import type { ArgonParams } from './types'

export const deriveKekBytes = async (
  password: string,
  salt: Uint8Array,
  params: ArgonParams,
) =>
  argon2id({
    password,
    salt,
    parallelism: params.parallelism,
    iterations: params.iterations,
    memorySize: params.memorySize,
    hashLength: 32,
    outputType: 'binary',
  })
