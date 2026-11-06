import type { IEventEmitter } from '@foxycape/core/kernal'
import { isLoggedIn } from './userQueries'
import {
  requestAiQuotaNotice,
  requestLogin,
  type AiQuotaNoticeIntensity,
} from './UserEventNames'

/** Official model is blocked. Logged-out users get the access choice; logged-in users get the quota choice. */
export const notifyOfficialQuotaExhausted = (
  events?: Pick<IEventEmitter, 'emit'>,
  options?: { intensity?: AiQuotaNoticeIntensity },
) => {
  if (!isLoggedIn()) {
    requestLogin(events, { reason: 'officialAi' })
    return
  }
  requestAiQuotaNotice(events, options)
}
