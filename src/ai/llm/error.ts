import { isNotLoginResponse, isOutOfAvailableAITokenResponse } from '@/api/ApiConstants'
import { CustomError, type ErrorCode } from '@/lib/error'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export type AIErrorCode =
  | 'no-ai-provider'
  | 'no-ai-token'
  | 'tool-call-not-handled'
  | 'tool-round-limit'
  | ErrorCode

export const extractErrorPayload = (error: unknown): unknown => {
  if (typeof error === 'string') {
    const start = error.indexOf('{')
    if (start >= 0) {
      try {
        return JSON.parse(error.slice(start))
      } catch {
        return error
      }
    }
    return error
  }
  if (!isRecord(error)) {
    return error
  }
  if (isNotLoginResponse(error.error) || isNotLoginResponse(error.data)) {
    return error.error ?? error.data
  }
  if (isNotLoginResponse(error)) {
    return error
  }
  if (isOutOfAvailableAITokenResponse(error.error) || isOutOfAvailableAITokenResponse(error.data)) {
    return error.error ?? error.data
  }
  if (isOutOfAvailableAITokenResponse(error)) {
    return error
  }
  if (typeof error.message === 'string') {
    return extractErrorPayload(error.message)
  }
  return error
}

export const isAiAccessDeniedError = (error: unknown): boolean => {
  if (error instanceof CustomError && error.code === 'no-ai-token') {
    return true
  }
  const payload = extractErrorPayload(error)
  return isNotLoginResponse(error) || isNotLoginResponse(payload)
}
