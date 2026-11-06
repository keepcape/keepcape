import { EventEmitter } from '@foxycape/core/kernal'
import type { User } from '@/user/types'
import { UserEventNames } from '@/user/UserEventNames'
import {
  bindUserSession,
  findOauth,
  isLoggedIn,
  isVip,
  setCurrentUser,
} from '@/user/userQueries'
import { afterEach, describe, expect, it } from 'vitest'

const future = () => new Date(Date.now() + 60_000)

const createUser = (overrides: Partial<User> = {}): User =>
  ({
    id: 'user-1',
    accountId: 'acc-1',
    accessToken: 'tok-1',
    accessTokenExpirationTime: future(),
    refreshToken: 'ref-1',
    refreshTokenExpirationTime: future(),
    isVip: 0,
    oauths: [],
    ...overrides,
  }) as User

afterEach(() => {
  setCurrentUser(undefined)
})

describe('userQueries session', () => {
  it('isLoggedIn and isVip read from currentUser', () => {
    expect(isLoggedIn()).toBe(false)
    expect(isVip()).toBe(false)

    setCurrentUser(
      createUser({
        isVip: 1,
        vipState: { purchasetype: 1, expired: false },
      }),
    )

    expect(isLoggedIn()).toBe(true)
    expect(isVip()).toBe(true)
  })

  it('findOauth reads oauths from currentUser', () => {
    setCurrentUser(
      createUser({
        oauths: [{ platformName: 'google', scopeType: 'netdisk', accessToken: 'g' }],
      }),
    )
    expect(findOauth('google', 'netdisk')?.accessToken).toBe('g')
    expect(findOauth('dropbox', 'netdisk')).toBeUndefined()
  })

  it('updates currentUser from login, refresh, and logout events', () => {
    const events = new EventEmitter()
    bindUserSession(events)

    const loggedIn = createUser({ id: 'login-user' })
    events.emit(UserEventNames.LoginSuccessfully, loggedIn)
    expect(isLoggedIn()).toBe(true)

    const refreshed = createUser({
      id: 'refresh-user',
      oauths: [{ platformName: 'google', scopeType: 'netdisk' }],
    })
    events.emit(UserEventNames.RefreshUserSuccessfully, refreshed)
    expect(findOauth('google', 'netdisk')).toBeTruthy()

    events.emit(UserEventNames.Logout)
    expect(isLoggedIn()).toBe(false)
    expect(findOauth('google', 'netdisk')).toBeUndefined()
  })
})
