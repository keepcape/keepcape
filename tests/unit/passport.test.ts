import { EventEmitter } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { AccessTokenAppender, Account, ApiAccessTokenKey } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { User } from '@/user/types'
import { setCurrentUser } from '../testUserSession'
import { createUserSession } from '@/user/userQueries'
import { afterEach, describe, expect, it } from 'vitest'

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

const createMockHttpClient = (): IHttpClient => ({
  get: async () => ({}),
  post: async () => ({}),
  getConfig: async (_urls, defaultValue) => defaultValue,
})

const createMockApiClient = (): IApiClient => ({
  post: async () => ({ success: false }),
  get: async () => ({ success: false }),
  sign: async (methodParameters) => ({ ...(methodParameters as Record<string, unknown>) }),
  setEnsureDeviceRegistered: () => undefined,
  httpClient: createMockHttpClient(),
  apiSettings: {
    endPoint: 'https://api.example.com',
    appId: 'test-app',
    getSecret: async () => '',
  },
})

const createAccount = (storage = new MemoryKVStorage()) =>
  new Account({
    apiClient: createMockApiClient(),
    storage,
    events: new EventEmitter(),
    userSession: createUserSession(),
  })

const createUser = (overrides: Partial<User> = {}): User =>
  ({
    id: 'user-1',
    accountId: 'acc-1',
    accessToken: 'tok-1',
    ...overrides,
  }) as User

afterEach(() => {
  setCurrentUser(undefined)
})

describe('Account', () => {
  it('returns empty owner id when no user is saved', async () => {
    const account = createAccount()
    await expect(account.getOwnerId()).resolves.toBe('')
  })

  it('returns saved user id from getOwnerId', async () => {
    const account = createAccount()
    await account.saveUser(createUser({ id: 'user-42' }))
    await expect(account.getOwnerId()).resolves.toBe('user-42')
  })
})

describe('AccessTokenAppender', () => {
  it('appends access token onto request parameters', async () => {
    const account = createAccount()
    await account.saveUser(createUser({ accessToken: 'tok-abc' }))
    const accessTokenAppender = new AccessTokenAppender(account)
    const parameters: Record<string, unknown> = { foo: 'bar' }
    await accessTokenAppender.appendAccessToken(parameters)
    expect(parameters[ApiAccessTokenKey]).toBe('tok-abc')
    expect(parameters.foo).toBe('bar')
  })

  it('leaves array bodies unchanged unless the request is raw', async () => {
    const account = createAccount()
    await account.saveUser(createUser({ accessToken: 'tok-abc' }))
    const accessTokenAppender = new AccessTokenAppender(account)
    const parameters = [{ foo: 'bar' }]
    await accessTokenAppender.appendAccessToken(parameters)
    expect(parameters).toEqual([{ foo: 'bar' }])
  })
})
