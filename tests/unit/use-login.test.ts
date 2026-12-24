import {
  beginAiQuotaNoticeCycle,
  consumePendingAiQuotaNotice,
  consumePendingLoginRequest,
  isEmail,
  requestAiQuotaNotice,
  requestLogin,
  UserEventNames,
} from '../testUserSession'
import { describe, expect, it } from 'vitest'

describe('isEmail', () => {
  it('accepts a simple email', () => {
    expect(isEmail('user@example.com')).toBe(true)
  })

  it('rejects a missing domain', () => {
    expect(isEmail('user@')).toBe(false)
    expect(isEmail('not-an-email')).toBe(false)
  })
})

describe('requestLogin', () => {
  it('emits NeedLogin and keeps a pending flag until consumed', () => {
    consumePendingLoginRequest()
    const emitted: string[] = []
    requestLogin({ emit: (eventName) => emitted.push(String(eventName)) })
    expect(emitted).toEqual([UserEventNames.NeedLogin])
    expect(consumePendingLoginRequest()).toEqual({ reason: 'default' })
    expect(consumePendingLoginRequest()).toBeNull()
  })

  it('keeps officialAi reason and does not downgrade a later default request', () => {
    consumePendingLoginRequest()
    const emitted: string[] = []
    requestLogin({ emit: (eventName) => emitted.push(String(eventName)) }, { reason: 'officialAi' })
    requestLogin({ emit: (eventName) => emitted.push(String(eventName)) })
    expect(emitted).toEqual([UserEventNames.NeedLogin])
    expect(consumePendingLoginRequest()).toEqual({ reason: 'officialAi' })
  })
})

describe('requestAiQuotaNotice', () => {
  it('emits AiQuotaExhausted and keeps a pending flag until consumed', () => {
    beginAiQuotaNoticeCycle()
    consumePendingAiQuotaNotice()
    const emitted: string[] = []
    requestAiQuotaNotice({ emit: (eventName) => emitted.push(String(eventName)) })
    expect(emitted).toEqual([UserEventNames.AiQuotaExhausted])
    expect(consumePendingAiQuotaNotice()).toEqual({ intensity: 'dialog' })
    expect(consumePendingAiQuotaNotice()).toBeNull()
  })

  it('does not downgrade a dialog notice to toast', () => {
    beginAiQuotaNoticeCycle()
    consumePendingAiQuotaNotice()
    const emitted: string[] = []
    requestAiQuotaNotice({ emit: (eventName) => emitted.push(String(eventName)) }, { intensity: 'dialog' })
    requestAiQuotaNotice({ emit: (eventName) => emitted.push(String(eventName)) }, { intensity: 'toast' })
    expect(emitted).toEqual([UserEventNames.AiQuotaExhausted])
    expect(consumePendingAiQuotaNotice()).toEqual({ intensity: 'dialog' })
  })

  it('upgrades a toast notice to dialog and emits again', () => {
    beginAiQuotaNoticeCycle()
    consumePendingAiQuotaNotice()
    const emitted: string[] = []
    requestAiQuotaNotice({ emit: (eventName) => emitted.push(String(eventName)) }, { intensity: 'toast' })
    requestAiQuotaNotice({ emit: (eventName) => emitted.push(String(eventName)) }, { intensity: 'dialog' })
    expect(emitted).toEqual([UserEventNames.AiQuotaExhausted, UserEventNames.AiQuotaExhausted])
    expect(consumePendingAiQuotaNotice()).toEqual({ intensity: 'dialog' })
  })

  it('opens the purchase dialog once per cycle', () => {
    beginAiQuotaNoticeCycle()
    consumePendingAiQuotaNotice()
    const emitted: string[] = []
    const emit = (eventName: string) => emitted.push(String(eventName))
    requestAiQuotaNotice({ emit }, { intensity: 'dialog' })
    requestAiQuotaNotice({ emit }, { intensity: 'dialog' })
    consumePendingAiQuotaNotice()
    beginAiQuotaNoticeCycle()
    requestAiQuotaNotice({ emit }, { intensity: 'dialog' })
    expect(emitted).toEqual([UserEventNames.AiQuotaExhausted, UserEventNames.AiQuotaExhausted])
  })
})
