import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import type { ResourceCover } from '@/bookshelf/types'
import { WebStorage } from '@/storage/WebStorage'

let dbSeq = 0

const USER_A = 'user-a'
const USER_B = 'user-b'
const GUEST = ''

const createRecord = (overrides: Partial<ResourceCover> = {}): ResourceCover => ({
  simpleId: 'simple-1',
  cover: 'data:image/jpeg;base64,abc',
  customCover: 'data:image/jpeg;base64,def',
  ...overrides,
})

describe('DexieCoverStorage', () => {
  const opened: WebStorage[] = []

  const create = () => {
    dbSeq += 1
    const instance = new WebStorage({ dbName: `cover-storage-test-${dbSeq}` })
    opened.push(instance)
    return instance
  }

  afterEach(async () => {
    const instances = opened.splice(0)
    await Promise.all(instances.map(async (instance) => {
      try {
        await instance.dropDb()
      } catch {
        // ignore
      }
      try {
        await instance.dispose()
      } catch {
        // ignore
      }
    }))
  })

  it('round-trips a cover through put and get', async () => {
    const { cover } = create()
    const item = createRecord()
    await cover.put(USER_A, item)
    const stored = await cover.get(USER_A, item.simpleId)
    expect(stored).toMatchObject({
      ownerId: USER_A,
      simpleId: 'simple-1',
      cover: item.cover,
      customCover: item.customCover,
    })
    expect(stored).not.toHaveProperty('resourceId')
  })

  it('isolates the same book across owners', async () => {
    const { cover } = create()
    await cover.put(USER_A, createRecord({ cover: 'data:a' }))
    await cover.put(USER_B, createRecord({ cover: 'data:b' }))
    await expect(cover.get(USER_A, 'simple-1')).resolves.toMatchObject({
      ownerId: USER_A,
      cover: 'data:a',
    })
    await expect(cover.get(USER_B, 'simple-1')).resolves.toMatchObject({
      ownerId: USER_B,
      cover: 'data:b',
    })
  })

  it('includes empty-owner rows when querying a signed-in owner', async () => {
    const { cover } = create()
    await cover.put(GUEST, createRecord({ cover: 'data:guest' }))
    await expect(cover.get(USER_A, 'simple-1')).resolves.toMatchObject({
      ownerId: '',
      cover: 'data:guest',
    })
  })

  it('deletes a cover for one owner', async () => {
    const { cover } = create()
    await cover.put(USER_A, createRecord())
    await cover.put(USER_B, createRecord())
    await cover.delete(USER_A, 'simple-1')
    await expect(cover.get(USER_A, 'simple-1')).resolves.toBeUndefined()
    await expect(cover.get(USER_B, 'simple-1')).resolves.toMatchObject({
      ownerId: USER_B,
    })
  })

  it('skips put and get when simpleId is empty', async () => {
    const { cover } = create()
    await cover.put(USER_A, createRecord({ simpleId: '' }))
    await expect(cover.get(USER_A, '')).resolves.toBeUndefined()
  })
})
