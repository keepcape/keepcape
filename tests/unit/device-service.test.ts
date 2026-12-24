import 'fake-indexeddb/auto'
import { webcrypto } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { IDevice } from '@foxycape/core/kernal'
import { DeviceService, DEVICE_REGIST_PATH } from '@/api/DeviceService'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { DeviceSignKeyRecord, IDeviceSignKeyStorage } from '@/storage/IDeviceSignKeyStorage'

const createMemorySignStore = (): IDeviceSignKeyStorage => {
  const rows = new Map<string, DeviceSignKeyRecord>()
  return {
    get: async (id) => rows.get(id),
    put: async (record) => {
      rows.set(record.id, record)
    },
  }
}

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
}

const createDevice = (): IDevice => ({
  getModel: () => 'test',
  getDeviceType: () => 'desktop',
  getInfo: () =>
    ({
      deviceToken: 'device-id',
      browserName: 'chrome',
    }) as ReturnType<IDevice['getInfo']>,
  getId: () => 'device-id',
  getOS: () => 'windows',
  getOSVersion: () => '10',
  getArch: () => 'x64',
  getLanguage: () => 'zh-CN',
  getOSThemeName: () => 'light',
})

const createMemoryKv = (): Pick<IKVStorage, 'get' | 'set'> => {
  const rows = new Map<string, unknown>()
  return {
    get: async <T>(tableName: string, key: string) => rows.get(`${tableName}\u0000${key}`) as T,
    set: async (tableName: string, key: string, content: unknown) => {
      rows.set(`${tableName}\u0000${key}`, content)
    },
  }
}

const createService = (
  post: (path: string, data: unknown) => Promise<unknown>,
  storage: Pick<IKVStorage, 'get' | 'set'> = createMemoryKv(),
) =>
  new DeviceService({
    apiClient: { post },
    device: createDevice(),
    storage,
    getCurrentLanguage: () => 'zh-cn',
    deviceSignKeyStore: createMemorySignStore(),
  })

describe('device registration gate', () => {
  it('registers once for concurrent callers and skips after success', async () => {
    let release: (value: unknown) => void = () => {}
    const pending = new Promise((resolve) => {
      release = resolve
    })
    const calls: Array<{ path: string; data: { dataJson?: string } }> = []
    const service = createService(async (path, data) => {
      calls.push({ path, data: data as { dataJson?: string } })
      return pending
    })

    const first = service.ensureRegistered()
    const second = service.ensureRegistered()
    await vi.waitFor(() => {
      expect(calls.map((call) => call.path)).toEqual([DEVICE_REGIST_PATH])
    })

    release({ success: true })
    await Promise.all([first, second])
    await service.ensureRegistered()
    expect(calls).toHaveLength(1)
    const payload = JSON.parse(calls[0]?.data.dataJson ?? '{}') as Record<string, unknown>
    expect(payload.deviceToken).toBe('device-id')
    expect(payload.browserName).toBe('chrome')
    expect(payload.currentLanguage).toBe('zh-cn')
    expect(payload.signPublicKey).toBeUndefined()
  })

  it('retries registration after a failure', async () => {
    const calls: string[] = []
    let response: unknown = { success: false, description: 'not stored' }
    const service = createService(async (path) => {
      calls.push(path)
      return response
    })

    await expect(service.ensureRegistered()).rejects.toThrow('not stored')
    response = { code: 200 }
    await service.ensureRegistered()
    expect(calls).toEqual([DEVICE_REGIST_PATH, DEVICE_REGIST_PATH])
  })

  it('skips registration when the same public key is already stored', async () => {
    const storage = createMemoryKv()
    const calls: string[] = []
    const post = async (path: string) => {
      calls.push(path)
      return { success: true }
    }
    await createService(post, storage).ensureRegistered()
    await createService(post, storage).ensureRegistered()
    expect(calls).toEqual([DEVICE_REGIST_PATH])
  })
})
