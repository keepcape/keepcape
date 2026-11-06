import type { IEventEmitter } from '@foxycape/core/kernal'
import { getHostContext, hasHostContext } from '@/hostContext'

export class UserEventNames {
  static readonly LoginSuccessfully = 'loginSuccessfully'
  static readonly RefreshUserSuccessfully = 'refreshUserSuccessfully'
  static readonly Logout = 'logout'
  static readonly JoinMemberSuccessfully = 'joinMemberSuccessfully'
  static readonly NeedLogin = 'needLogin'
  static readonly AiQuotaExhausted = 'aiQuotaExhausted'
  static readonly StorageFull = 'storageFull'
}

export type NeedLoginReason = 'officialAi'

export type PendingLoginRequest = {
  reason: NeedLoginReason | 'default'
}

let pendingNeedLogin: PendingLoginRequest | null = null
let lastAutomaticLoginReason: PendingLoginRequest['reason'] | null = null

export const lastRequestedLoginReason = () => lastAutomaticLoginReason
let accessNoticeCycle = 0
let accessDialogShownCycle = -1
let accessGateOccupied = false

/** True while a login, access, model, language, or storage gate is visible. */
export const setAccessGateOccupied = (occupied: boolean) => {
  accessGateOccupied = occupied
}

const isOfficialAiDialogBlocked = () =>
  accessGateOccupied || accessDialogShownCycle === accessNoticeCycle

export const requestLogin = (
  events?: Pick<IEventEmitter, 'emit'>,
  options?: { reason?: NeedLoginReason },
) => {
  const reason = options?.reason ?? 'default'
  if (reason === 'officialAi') {
    if (isOfficialAiDialogBlocked()) {
      return
    }
  } else if (accessGateOccupied) {
    return
  }
  const prev = pendingNeedLogin
  if (prev) {
    if (reason === 'officialAi' && prev.reason !== 'officialAi') {
      pendingNeedLogin = { reason: 'officialAi' }
    }
    return
  }
  pendingNeedLogin = { reason }
  lastAutomaticLoginReason = reason
  if (reason === 'officialAi') {
    accessDialogShownCycle = accessNoticeCycle
  }
  const target = events ?? (hasHostContext() ? getHostContext().events : undefined)
  target?.emit(UserEventNames.NeedLogin)
}

export const consumePendingLoginRequest = () => {
  const pending = pendingNeedLogin
  pendingNeedLogin = null
  return pending
}

export type AiQuotaNoticeIntensity = 'dialog' | 'toast'

export type PendingAiQuotaNotice = {
  intensity: AiQuotaNoticeIntensity
}

const AI_QUOTA_NOTICE_RANK: Record<AiQuotaNoticeIntensity, number> = {
  toast: 1,
  dialog: 2,
}

let pendingAiQuotaNotice: PendingAiQuotaNotice | null = null

/** Allow one official-AI access dialog for the next user-started AI action. */
export const beginAiQuotaNoticeCycle = () => {
  accessNoticeCycle += 1
}

export const requestAiQuotaNotice = (
  events?: Pick<IEventEmitter, 'emit'>,
  options?: { intensity?: AiQuotaNoticeIntensity },
) => {
  const intensity = options?.intensity ?? 'dialog'
  if (isOfficialAiDialogBlocked()) {
    return
  }
  const prev = pendingAiQuotaNotice
  const nextIntensity =
    prev && AI_QUOTA_NOTICE_RANK[prev.intensity] >= AI_QUOTA_NOTICE_RANK[intensity]
      ? prev.intensity
      : intensity
  pendingAiQuotaNotice = { intensity: nextIntensity }
  if (nextIntensity === 'dialog') {
    accessDialogShownCycle = accessNoticeCycle
  }
  if (prev && prev.intensity === nextIntensity) {
    return
  }
  const target = events ?? (hasHostContext() ? getHostContext().events : undefined)
  target?.emit(UserEventNames.AiQuotaExhausted)
}

export const consumePendingAiQuotaNotice = () => {
  const pending = pendingAiQuotaNotice
  pendingAiQuotaNotice = null
  return pending
}

let pendingStorageFullNotice = false

export const requestStorageFullNotice = (events?: Pick<IEventEmitter, 'emit'>) => {
  if (accessGateOccupied || pendingStorageFullNotice) {
    return
  }
  pendingStorageFullNotice = true
  const target = events ?? (hasHostContext() ? getHostContext().events : undefined)
  target?.emit(UserEventNames.StorageFull)
}

export const consumePendingStorageFullNotice = () => {
  const pending = pendingStorageFullNotice
  pendingStorageFullNotice = false
  return pending
}
