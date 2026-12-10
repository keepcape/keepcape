import { afterEach, describe, expect, it, vi } from 'vitest'
import { Account } from '@/account'
import {
  NETDISK_REFRESH_LEAD_MS,
  NetdiskCredentialStore,
  netdiskAccessIsCurrent,
  readNetdiskAccessToken,
} from '@/netdisk/netdiskCredentials'
import { setHostContext } from '@/hostContext'
import type { IHostContext } from '@/IHostContext'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { User } from '@/user/types'
import { setCurrentUser } from '@/user/userQueries'

class MemoryKVStorage implements IKVStorage {
  private readonly tables = new Map<string, Map<string, unknown>>()

  private table(name: string) {
    let current = this.tables.get(name)
    if (!current) {
      current = new Map()
      this.tables.set(name, current)
    }
    return current
  }

  async get<T>(tableName: string, key: string) {
    return this.table(tableName).get(key) as T
  }

  async find<T>() {
    return undefined as T
  }

  async filter<T>() {
    return [] as T[]
  }

  async getAll<T>(tableName: string) {
    return new Map(this.table(tableName)) as Map<string, T>
  }

  async set<T>(tableName: string, key: string, content: T) {
    this.table(tableName).set(key, content)
  }

  async count(tableName: string) {
    return this.table(tableName).size
  }

  async delete(tableName: string, key: string) {
    this.table(tableName).delete(key)
  }

  async dropTable(tableName: string) {
    this.tables.delete(tableName)
  }

  async getTableNames() {
    return [...this.tables.keys()]
  }
}

const future = (lead: number) => new Date(Date.now() + lead).toISOString()

afterEach(() => {
  setCurrentUser(undefined)
  setHostContext(undefined as unknown as IHostContext)
})

describe('netdisk credentials', () => {
  it('uses a stored access token that still has more than two minutes left', () => {
    expect(
      netdiskAccessIsCurrent({
        accessToken: 'ya29',
        clientToken: 'device-key',
        accessTokenExpiry: future(NETDISK_REFRESH_LEAD_MS + 60_000),
      }),
    ).toBe(true)
  })

  it('asks for a refresh inside the lead window', () => {
    expect(
      netdiskAccessIsCurrent({
        accessToken: 'ya29',
        clientToken: 'device-key',
        accessTokenExpiry: future(NETDISK_REFRESH_LEAD_MS - 1_000),
      }),
    ).toBe(false)
  })

  it('keeps the netdisk ticket out of the account user', async () => {
    const account = new Account({
      apiClient: { post: vi.fn() } as never,
      storage: new MemoryKVStorage(),
      events: { emit: vi.fn() } as never,
    })
    await account.saveUser({
      oauths: [
        { platformName: 'google', scopeType: 'netdisk', accessToken: 'drive' },
        { platformName: 'google', scopeType: 'user', accessToken: 'account' },
      ],
    } as User)
    expect((await account.getUser())?.oauths).toEqual([
      { platformName: 'google', scopeType: 'user', accessToken: 'account' },
    ])
  })

  it('returns an empty token when the device has no client token', async () => {
    const kv = new MemoryKVStorage()
    const post = vi.fn()
    setHostContext({
      storage: { kv },
      apiClient: { post },
      account: { getUser: async () => ({ refreshToken: 'user-refresh' }) },
    } as unknown as IHostContext)
    setCurrentUser({
      accessToken: 'access',
      accessTokenExpirationTime: future(60 * 60 * 1000),
      refreshToken: 'user-refresh',
      refreshTokenExpirationTime: future(60 * 60 * 1000),
    } as User)
    await expect(readNetdiskAccessToken('google')).resolves.toBe('')
    expect(post).not.toHaveBeenCalled()
  })

  it('reads a fresh local ticket without calling getoauth', async () => {
    const kv = new MemoryKVStorage()
    const post = vi.fn()
    const store = new NetdiskCredentialStore(kv)
    await store.save({
      platformName: 'Google',
      accessToken: 'ya29-local',
      clientToken: 'device-key',
      scopeType: 'netdisk',
      accessTokenExpiry: future(10 * 60 * 1000),
    })
    setHostContext({
      storage: { kv },
      apiClient: { post },
      account: { getUser: async () => undefined },
    } as unknown as IHostContext)
    await expect(readNetdiskAccessToken('google')).resolves.toBe('ya29-local')
    expect(post).not.toHaveBeenCalled()
    expect(await store.get('google')).toMatchObject({ clientToken: 'device-key' })
  })

  it('refreshes an expired ticket with the device client token and without an account', async () => {
    const kv = new MemoryKVStorage()
    const store = new NetdiskCredentialStore(kv)
    await store.save({
      platformName: 'google',
      accessToken: 'ya29-old',
      clientToken: 'device-key',
      scopeType: 'netdisk',
      accessTokenExpiry: future(30 * 1000),
    })
    const post = vi.fn(async (_url: string, body: { dataJson: string }) => {
      const payload = JSON.parse(body.dataJson) as Record<string, string>
      expect(payload).toEqual({ clientToken: 'device-key', platformName: 'google' })
      expect(payload.refreshToken).toBeUndefined()
      return {
        success: true,
        data: {
          accessToken: 'ya29-new',
          clientToken: 'device-key',
          platformName: 'google',
          accessTokenExpiry: future(60 * 60 * 1000),
          scopeType: 'netdisk',
        },
      }
    })
    setHostContext({
      storage: { kv },
      apiClient: { post },
      account: { getUser: async () => undefined },
    } as unknown as IHostContext)
    setCurrentUser(undefined)
    await expect(readNetdiskAccessToken('google')).resolves.toBe('ya29-new')
    expect(await store.get('google')).toMatchObject({ accessToken: 'ya29-new', clientToken: 'device-key' })
  })
})
