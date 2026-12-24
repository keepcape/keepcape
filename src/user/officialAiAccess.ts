import type { IEventEmitter } from '@foxycape/core/kernal'
import {
  requestAiQuotaNotice,
  requestLogin,
  type AiQuotaNoticeIntensity,
} from './UserEventNames'

/** Official model is blocked. Logged-out users get the access choice; logged-in users get the quota choice. */
export const notifyOfficialQuotaExhausted = (
  events: Pick<IEventEmitter, 'emit'> | undefined,
  options: { intensity?: AiQuotaNoticeIntensity; isLoggedIn: () => boolean },
) => {
  if (!options.isLoggedIn()) {
    requestLogin(events, { reason: 'officialAi' })
    return
  }
  requestAiQuotaNotice(events, options)
}
