import type { AIErrorCode } from './error'

export interface IAiErrorThrower {
  throw(errorContent: string, code?: AIErrorCode): never
}
