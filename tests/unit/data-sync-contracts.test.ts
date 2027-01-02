import { describe, expect, it, vi } from 'vitest'
import { HttpClient } from '@foxycape/core/kernal/network/HttpClient'
import { createNetdiskRequest } from '@/data-sync/sync-source/create-netdisk-request'
import { authorizeBaidu, authorizeBasic, authorizeBearer } from '@/data-sync/sync-source/authorize-http'
import { SyncScheduler } from '@/data-sync/SyncScheduler'
import { createSyncTableDrivers } from '@/data-sync/tables/createSyncTableDrivers'
import { TableNames } from '@/storage/TableNames'
import type { BookSyncResolver } from '@/cloud/BookSyncResolver'
import type { IStorage } from '@/storage/IStorage'

describe('SyncScheduler', () => {
  it('runs the injected callback', async () => {
    const run = vi.fn(async () => {})
    const scheduler = new SyncScheduler(run, 60_000)
    scheduler.start()
    await vi.waitFor(() => {
      expect(run).toHaveBeenCalled()
    })
    scheduler.stop()
  })
})

describe('resource payload', () => {
  it('writes resource json for a drive channel without an official file id', async () => {
    const drivers = createSyncTableDrivers({
      storage: {} as IStorage,
      bookResolver: {
        isIncluded: () => true,
        isIdIncluded: () => true,
      } as unknown as BookSyncResolver,
      getScope: () => 'all',
    })
    const resource = drivers.find((driver) => driver.name === TableNames.ResourceTableName)
    const book = { simpleId: 'book-1', title: 'Netdisk book', filePath: 'files/ab/abc', remoteResourceId: 'old' }
    const payload = await resource?.toPayload('book-1', book, 'google-drive')
    expect(payload).toMatchObject({ simpleId: 'book-1', title: 'Netdisk book', filePath: 'files/ab/abc' })
    expect(payload).not.toHaveProperty('remoteResourceId')
    expect(await resource?.toPayload('book-1', book, 'official')).toMatchObject({
      simpleId: 'book-1',
      title: 'Netdisk book',
    })
    expect(await resource?.toPayload('book-1', { simpleId: 'book-1' }, 'official')).toBeNull()
  })
})

describe('createNetdiskRequest', () => {
  it('retries once after 401 with forceRefresh', async () => {
    const seen: string[] = []
    const refreshFlags: boolean[] = []
    vi.stubGlobal('fetch', async (_input: string, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get('Authorization') ?? ''
      seen.push(auth)
      if (auth !== 'Bearer fresh') {
        return new Response('expired', { status: 401 })
      }
      return new Response('ok', { status: 200 })
    })
    const request = createNetdiskRequest(
      new HttpClient(),
      authorizeBearer(async (forceRefresh) => {
        refreshFlags.push(forceRefresh)
        return forceRefresh ? 'fresh' : 'stale'
      }),
    )
    const response = await request('https://example.test/item')
    expect(response.status).toBe(200)
    expect(refreshFlags).toEqual([false, true])
    expect(seen).toEqual(['Bearer stale', 'Bearer fresh'])
    vi.unstubAllGlobals()
  })

  it('lets authorize rewrite the request URL', async () => {
    const seen: string[] = []
    vi.stubGlobal('fetch', async (input: string) => {
      seen.push(input)
      return new Response('ok', { status: 200 })
    })
    const request = createNetdiskRequest(
      new HttpClient(),
      authorizeBaidu(async () => 'baidu-token'),
    )
    const response = await request('https://pan.baidu.com/rest/2.0/xpan/file?method=list')
    expect(response.status).toBe(200)
    expect(seen).toEqual(['https://pan.baidu.com/rest/2.0/xpan/file?method=list&access_token=baidu-token'])
    vi.unstubAllGlobals()
  })

  it('writes Basic and Bearer headers from the helpers', async () => {
    const basic = await authorizeBasic('user', 'pass')(
      { input: 'https://example.test/dav' },
      { forceRefresh: false },
    )
    const bearer = await authorizeBearer(async () => 'drive-token')(
      { input: 'https://example.test/drive' },
      { forceRefresh: false },
    )
    expect(new Headers(basic.init?.headers).get('Authorization')).toBe(`Basic ${btoa('user:pass')}`)
    expect(new Headers(bearer.init?.headers).get('Authorization')).toBe('Bearer drive-token')
  })
})
