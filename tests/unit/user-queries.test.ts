import { EventEmitter } from '@foxycape/core/kernal'
import type { User } from '@/user/types'
import { UserEventNames } from '@/user/UserEventNames'
import { createUserSession } from '@/user/userQueries'
import { describe, expect, it } from 'vitest'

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

describe('userQueries session', () => {
  it('isLoggedIn and isVip read from currentUser', () => {
    const session = createUserSession()
    expect(session.isLoggedIn()).toBe(false)
    expect(session.isVip()).toBe(false)

    session.setCurrentUser(
      createUser({
        isVip: 1,
        vipState: { purchasetype: 1, expired: false },
      }),
    )

    expect(session.isLoggedIn()).toBe(true)
    expect(session.isVip()).toBe(true)
  })

  it('findOauth reads oauths from currentUser', () => {
    const session = createUserSession()
    session.setCurrentUser(
      createUser({
        oauths: [{ platformName: 'google', scopeType: 'netdisk', accessToken: 'g' }],
      }),
    )
    expect(session.findOauth('google', 'netdisk')?.accessToken).toBe('g')
    expect(session.findOauth('dropbox', 'netdisk')).toBeUndefined()
  })

  it('updates currentUser from login, refresh, and logout events', () => {
    const session = createUserSession()
    const events = new EventEmitter()
    session.bind(events)

    const loggedIn = createUser({ id: 'login-user' })
    events.emit(UserEventNames.LoginSuccessfully, loggedIn)
    expect(session.isLoggedIn()).toBe(true)

    const refreshed = createUser({
      id: 'refresh-user',
      oauths: [{ platformName: 'google', scopeType: 'netdisk' }],
    })
    events.emit(UserEventNames.RefreshUserSuccessfully, refreshed)
    expect(session.findOauth('google', 'netdisk')).toBeTruthy()

    events.emit(UserEventNames.Logout)
    expect(session.isLoggedIn()).toBe(false)
    expect(session.findOauth('google', 'netdisk')).toBeUndefined()
  })
})
