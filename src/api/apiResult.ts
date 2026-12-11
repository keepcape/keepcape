import { isRecord } from '@/lib/is'

export type ApiResult<T = unknown> = {
  success?: boolean
  code?: number
  message?: string
  description?: string
  data?: T
}

export const asApiResult = <T>(value: unknown): ApiResult<T> | undefined => {
  if (!isRecord(value)) {
    return undefined
  }
  return value as ApiResult<T>
}
