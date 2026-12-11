import type { IEventEmitter } from '@foxycape/core/kernal'
import { isNotLoginResponse } from '@/api/ApiConstants'
import { CustomError } from '@/lib/error'
import { isRecord } from '@/lib/is'
import { requestLogin, type NeedLoginReason } from '@/user/UserEventNames'
import type { AIErrorCode } from './error'
import type { IAiErrorThrower } from './IAiErrorThrower'

const readNeedLoginReason = (payload: unknown): NeedLoginReason | undefined => {
  if (isRecord(payload) && payload.reason === 'officialAi') {
    return 'officialAi'
  }
  return undefined
}

export class AiErrorThrower implements IAiErrorThrower {
  constructor(private readonly events: Pick<IEventEmitter, 'emit'>) {}

  throw = (errorContent: string, code?: AIErrorCode): never => {
    let errorMessage: string = errorContent
    let errorCode: AIErrorCode | undefined = code
    try {
      const json = JSON.parse(errorContent)
      if (json) {
        this.notifyNeedLoginIf(json)
        errorMessage = json.description || json.message
        errorCode = code ?? json.code
      }
    } catch {
      this.notifyNeedLoginIf(errorContent)
    }
    throw new CustomError(errorMessage, errorCode)
  }

  private notifyNeedLoginIf = (
    payload: unknown,
    options?: { reason?: NeedLoginReason },
  ) => {
    if (isNotLoginResponse(payload)) {
      const reason = options?.reason ?? readNeedLoginReason(payload)
      requestLogin(this.events, reason ? { reason } : undefined)
      return true
    }
    return false
  }
}
