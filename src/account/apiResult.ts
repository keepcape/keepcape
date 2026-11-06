import { JsonConvert } from '@foxycape/core/kernal'
import type { User } from '@/user/types'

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

export const parseUser = (data: unknown): User | undefined => {
  if (data == null) {
    return undefined
  }
  return JsonConvert.parse(JsonConvert.stringify(data)) as User
}

export const decodeJwt = (jwt: string): Record<string, unknown> | undefined => {
  try {
    const payload = jwt.split('.')[1]
    if (!payload) {
      return undefined
    }
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
    return JSON.parse(atob(padded)) as Record<string, unknown>
  } catch {
    return undefined
  }
}

export const readJwtUserId = (accessToken: string): string | undefined => {
  const payload = decodeJwt(accessToken)
  const rawUser = payload?.user
  if (typeof rawUser !== 'string') {
    return undefined
  }
  try {
    const user = JSON.parse(rawUser) as { UserId?: string }
    return user?.UserId
  } catch {
    return undefined
  }
}
