import 'fake-indexeddb/auto'
import { webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { IDevice } from '@foxycape/core/kernal'
import type { ICrypto } from '@foxycape/core/kernal/crypto/ICrypto'
import type { HttpClientOptions, IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { ApiClient } from '@/api/ApiClient'
import { isNotLoginResponse, isOutOfAvailableAITokenResponse, ResponseCode } from '@/api/ApiConstants'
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

const signStore = createMemorySignStore()

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
}

const createMockDevice = (): IDevice => ({
  getModel: () => 'test',
  getDeviceType: () => 'desktop',
  getInfo: () => ({}) as ReturnType<IDevice['getInfo']>,
  getId: () => 'device-id',
  getOS: () => 'windows',
  getOSVersion: () => '10',
  getArch: () => 'x64',
  getLanguage: () => 'zh-CN',
  getOSThemeName: () => 'light',
})

const createMockCrypto = (): ICrypto => ({
  digest: async () => 'a'.repeat(40),
  encrypt: async () => new ArrayBuffer(0),
  decrypt: async () => new ArrayBuffer(0),
})

describe('reader network', () => {
  it('exposes response codes', () => {
    expect(ResponseCode.Success).toBe(200)
    expect(ResponseCode.AccessTokenExpired).toBe(18)
    expect(ResponseCode.NotLogin).toBe(34)
  })

  it('detects NotLogin from code or data', () => {
    expect(isNotLoginResponse({ code: ResponseCode.NotLogin })).toBe(true)
    expect(isNotLoginResponse({ data: ResponseCode.NotLogin })).toBe(true)
    expect(isNotLoginResponse({ data: '34' })).toBe(true)
    expect(isNotLoginResponse(ResponseCode.NotLogin)).toBe(true)
    expect(isNotLoginResponse({ code: ResponseCode.Success })).toBe(false)
    expect(isNotLoginResponse({ data: ResponseCode.NoRecord })).toBe(false)
  })

  it('detects OutofAvailableAITokenCount from code or data', () => {
    expect(isOutOfAvailableAITokenResponse({ code: ResponseCode.OutofAvailableAITokenCount })).toBe(true)
    expect(isOutOfAvailableAITokenResponse({ data: ResponseCode.OutofAvailableAITokenCount })).toBe(true)
    expect(isOutOfAvailableAITokenResponse({ data: '420' })).toBe(true)
    expect(isOutOfAvailableAITokenResponse(ResponseCode.OutofAvailableAITokenCount)).toBe(true)
    expect(isOutOfAvailableAITokenResponse({ code: ResponseCode.Success })).toBe(false)
    expect(isOutOfAvailableAITokenResponse({ data: ResponseCode.NotLogin })).toBe(false)
  })

  it('signs and posts through IApiClient using core IHttpClient', async () => {
    const calls: Array<{ url: string; body: FormData }> = []
    const httpClient: IHttpClient = {
      get: async () => ({}),
      post: async (url, data, _options?: HttpClientOptions) => {
        calls.push({ url, body: data as FormData })
        return { code: ResponseCode.Success, Message: 'ok' }
      },
      getConfig: async (_urls, defaultValue) => defaultValue,
    }

    const apiClient = new ApiClient(httpClient, createMockDevice(), createMockCrypto(), {
      endPoint: 'https://api.example.com',
      appId: 'test-app',
      getSecret: async () => 'secret',
      camelcase: true,
      serverIsSupportCamelcase: false,
    }, signStore)

    const result = (await apiClient.post('/reader/ping', { foo: 'bar' })) as {
      code: number
      message?: string
    }

    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://api.example.com/reader/ping')
    expect(calls[0].body.get('foo')).toBe('bar')
    expect(calls[0].body.get('X_Public_AppId')).toBe('test-app')
    expect(calls[0].body.get('X_Public_SignAlg')).toBe('ecdsa-p256-sha256')
    expect(String(calls[0].body.get('X_Public_SignPublicKey') ?? '').length).toBeGreaterThan(40)
    expect(String(calls[0].body.get('X_Public_Token') ?? '').length).toBeGreaterThan(40)
    expect(result.code).toBe(ResponseCode.Success)
    expect(result.message).toBe('ok')
  })

  it('holds a signed API call until device registration succeeds', async () => {
    const calls: string[] = []
    let releaseRegistration: () => void = () => {}
    const registration = new Promise<void>((resolve) => {
      releaseRegistration = resolve
    })
    const httpClient: IHttpClient = {
      get: async (url) => {
        calls.push(url)
        return { code: ResponseCode.Success }
      },
      post: async (url) => {
        calls.push(url)
        return { code: ResponseCode.Success }
      },
      getConfig: async (_urls, defaultValue) => defaultValue,
    }
    const apiClient = new ApiClient(httpClient, createMockDevice(), createMockCrypto(), {
      endPoint: 'https://api.example.com',
      appId: 'test-app',
      getSecret: async () => 'secret',
    }, signStore)
    apiClient.setEnsureDeviceRegistered(() => registration)

    const pending = apiClient.post('/reader/license/verify', { license: 'key' })
    await Promise.resolve()
    expect(calls).toHaveLength(0)

    releaseRegistration()
    await pending
    expect(calls).toEqual(['https://api.example.com/reader/license/verify'])
  })

  it('does not wait for registration when posting the regist path', async () => {
    let waited = false
    const httpClient: IHttpClient = {
      get: async () => ({}),
      post: async (url) => url,
      getConfig: async (_urls, defaultValue) => defaultValue,
    }
    const apiClient = new ApiClient(httpClient, createMockDevice(), createMockCrypto(), {
      endPoint: 'https://api.example.com',
      appId: 'test-app',
      getSecret: async () => 'secret',
    }, signStore)
    apiClient.setEnsureDeviceRegistered(async () => {
      waited = true
    })

    await apiClient.post('/reader/device/regist', { dataJson: '{}' })
    expect(waited).toBe(false)
  })

  it('waits for registration before sign() builds a navigation query', async () => {
    let waited = false
    const httpClient: IHttpClient = {
      get: async () => ({}),
      post: async () => ({}),
      getConfig: async (_urls, defaultValue) => defaultValue,
    }
    const apiClient = new ApiClient(httpClient, createMockDevice(), createMockCrypto(), {
      endPoint: 'https://api.example.com',
      appId: 'test-app',
      getSecret: async () => 'secret',
    }, signStore)
    apiClient.setEnsureDeviceRegistered(async () => {
      waited = true
    })

    const signed = await apiClient.sign({ provider: 'google' })
    expect(waited).toBe(true)
    expect(signed.X_Public_SignAlg).toBe('ecdsa-p256-sha256')
    expect(String(signed.X_Public_SignPublicKey ?? '').length).toBeGreaterThan(40)
    expect(signed.provider).toBe('google')
  })

  it('returns false when endpoint is missing for relative methods', async () => {
    const apiClient = new ApiClient(
      {
        get: async () => ({}),
        post: async () => ({}),
        getConfig: async (_urls, defaultValue) => defaultValue,
      },
      createMockDevice(),
      createMockCrypto(),
      {
        endPoint: '',
        appId: 'test-app',
        getSecret: async () => '',
      },
    )
    await expect(apiClient.get('/reader/ping', {})).resolves.toBe(false)
  })
})
