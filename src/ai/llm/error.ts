import { isNotLoginResponse, isOutOfAvailableAITokenResponse } from '@/network/ApiConstants'
import { requestLogin, type NeedLoginReason } from '@/user/UserEventNames'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const readNeedLoginReason = (payload: unknown): NeedLoginReason | undefined => {
  if (isRecord(payload) && payload.reason === 'officialAi') {
    return 'officialAi'
  }
  return undefined
}

export class CustomError extends Error {
  constructor(
    message?: string,
    public code?: ErrorCode,
  ) {
    super(message)
  }
}

export type ErrorCode =
  | 'no-ai-provider'
  | 'no-ai-token'
  | 'tool-call-not-handled'
  | 'tool-round-limit'
  | (string & {})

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

export const notifyNeedLoginIf = (
  payload: unknown,
  options?: { reason?: NeedLoginReason },
) => {
  if (isNotLoginResponse(payload)) {
    const reason = options?.reason ?? readNeedLoginReason(payload)
    requestLogin(undefined, reason ? { reason } : undefined)
    return true
  }
  return false
}

export const throwError = (errorContent: string, code?: ErrorCode): never => {
  let errorMessage: string = errorContent
  let errorCode: ErrorCode | undefined = code
  try {
    const json = JSON.parse(errorContent)
    if (json) {
      notifyNeedLoginIf(json)
      errorMessage = json.description || json.message
      errorCode = code ?? json.code
    }
  } catch {
    notifyNeedLoginIf(errorContent)
  }
  throw new CustomError(errorMessage, errorCode)
}
