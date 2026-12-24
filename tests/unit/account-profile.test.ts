import { describe, expect, it, vi } from 'vitest'
import { Account } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import type { IKVStorage } from '@/storage/IKVStorage'
import { currentUser, setCurrentUser } from '../testUserSession'
import type { User } from '@/user'
import { getHostContext } from '@/hostContext'

const createUser = (overrides?: Partial<User>): User =>
  ({
    id: 'user-1',
    nickName: 'old-name',
    email: '',
    userFace: '',
    accessToken: 'tok',
    ...overrides,
  }) as User

const createAccount = (post: (method: string, data: unknown) => Promise<unknown>, user: User) => {
  const storage = {
    get: vi.fn(async () => user),
    set: vi.fn(async () => undefined),
    delete: vi.fn(async () => undefined),
  }
  return {
    account: new Account({
      apiClient: { post } as unknown as IApiClient,
      storage: storage as unknown as IKVStorage,
      events: { emit: vi.fn(), on: vi.fn(), off: vi.fn() } as Account['deps']['events'],
      userSession: getHostContext().services.userSession,
    }),
    storage,
  }
}

describe('Account profile', () => {
  it('posts nickname to user/update and keeps it locally', async () => {
    const post = vi.fn(async () => ({ success: true }))
    const user = createUser()
    const { account, storage } = createAccount(post, user)
    await account.getUser()
    const result = await account.updateProfile({ nickName: 'new-name' })
    expect(result).toEqual({ success: true })
    expect(post).toHaveBeenCalledWith('/reader/user/update', {
      dataJson: JSON.stringify({ nickName: 'new-name' }),
    })
    expect(storage.set).toHaveBeenCalledWith(
      'user',
      'identity',
      expect.objectContaining({ nickName: 'new-name' }),
    )
    setCurrentUser(undefined)
  })

  it('posts email to user/bindemail', async () => {
    const post = vi.fn(async () => ({ success: true }))
    const user = createUser()
    const { account } = createAccount(post, user)
    await account.getUser()
    const result = await account.bindEmail('a@example.com', '123456')
    expect(result).toEqual({ success: true })
    expect(post).toHaveBeenCalledWith('/reader/user/bindemail', {
      email: 'a@example.com',
      verifyCode: '123456',
    })
    setCurrentUser(undefined)
  })

  it('adjusts currentFileLength locally and floors at zero', async () => {
    const user = createUser({ currentFileLength: 100 })
    const { account, storage } = createAccount(async () => ({ success: true }), user)
    await account.getUser()
    await account.adjustCurrentFileLength(-40)
    expect(storage.set).toHaveBeenCalledWith(
      'user',
      'identity',
      expect.objectContaining({ currentFileLength: 60 }),
    )
    expect(currentUser.value?.currentFileLength).toBe(60)
    await account.adjustCurrentFileLength(-1000)
    expect(currentUser.value?.currentFileLength).toBe(0)
    setCurrentUser(undefined)
  })

  it('posts to passport/delete and clears the local user', async () => {
    const post = vi.fn(async () => ({ success: true }))
    const user = createUser()
    const { account, storage } = createAccount(post, user)
    await account.getUser()
    const result = await account.deleteUser()
    expect(result).toEqual({ success: true })
    expect(post).toHaveBeenCalledWith('/reader/passport/delete', {}, true)
    expect(storage.delete).toHaveBeenCalledWith('user', 'identity')
    expect(currentUser.value).toBeUndefined()
  })

  it('keeps the local user when passport/delete fails', async () => {
    const post = vi.fn(async () => ({ success: false, description: 'Require login' }))
    const user = createUser()
    const { account, storage } = createAccount(post, user)
    await account.getUser()
    const result = await account.deleteUser()
    expect(result).toEqual({ success: false, message: 'Require login' })
    expect(storage.delete).not.toHaveBeenCalled()
    setCurrentUser(undefined)
  })

  it('returns the server message when update fails', async () => {
    const post = vi.fn(async () => ({ success: false, description: '该昵称已被使用' }))
    const { account } = createAccount(post, createUser())
    await account.getUser()
    const result = await account.updateProfile({ nickName: 'taken' })
    expect(result).toEqual({ success: false, message: '该昵称已被使用' })
    setCurrentUser(undefined)
  })
})
