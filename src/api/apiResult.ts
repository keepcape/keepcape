export type ApiResult<T = unknown> = {
  success?: boolean
  code?: number
  message?: string
  description?: string
  data?: T
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export const asApiResult = <T>(value: unknown): ApiResult<T> | undefined => {
  if (!isRecord(value)) {
    return undefined
  }
  return value as ApiResult<T>
}
