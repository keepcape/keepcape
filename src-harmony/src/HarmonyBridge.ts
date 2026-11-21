export type HarmonyInsets = {
  top: number
  right: number
  bottom: number
  left: number
}

export type HarmonyDeviceProfile = {
  deviceType: string
  osVersion: string
  model: string
  brand: string
  id: string
  arch: string
  sdkApiVersion: number
}

type BridgeResult = {
  id: string
  ok: boolean
  result?: unknown
  error?: string
}

type PendingCall = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

type HarmonyEventListener = (event: string, payload: unknown) => void

type NativeBridge = {
  post: (raw: string) => void
}

const pending = new Map<string, PendingCall>()
const listeners = new Set<HarmonyEventListener>()

const nativeBridge = (): NativeBridge | undefined => window.keepcapeNative

export const isHarmonyShell = () => nativeBridge() != null

export const callHarmony = <T>(method: string, args?: unknown): Promise<T> => {
  const bridge = nativeBridge()
  if (!bridge) {
    return Promise.reject(new Error('Harmony bridge is unavailable'))
  }
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
  const result = new Promise<T>((resolve, reject) => {
    pending.set(id, {
      resolve: (value) => resolve(value as T),
      reject,
    })
  })
  bridge.post(JSON.stringify({ id, method, args: args ?? null }))
  return result
}

export const onHarmonyEvent = (listener: HarmonyEventListener) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const settle = (payload: BridgeResult) => {
  const item = pending.get(payload.id)
  if (!item) {
    return
  }
  pending.delete(payload.id)
  if (payload.ok) {
    item.resolve(payload.result)
    return
  }
  item.reject(new Error(payload.error || 'Harmony call failed'))
}

const emit = (event: string, payload?: unknown) => {
  for (const listener of listeners) {
    listener(event, payload)
  }
}

declare global {
  interface Window {
    keepcapeNative?: NativeBridge
    keepcapeHarmony?: {
      settle: (payload: BridgeResult) => void
      emit: (event: string, payload?: unknown) => void
    }
  }
}

window.keepcapeHarmony = { settle, emit }
