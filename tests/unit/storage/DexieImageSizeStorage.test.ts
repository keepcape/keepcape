import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import type { StoredImageSizes } from '@/storage/IImageSizeStorage'
import { WebStorage } from '@/storage/WebStorage'

let dbSeq = 0

const USER_A = 'user-a'
const USER_B = 'user-b'
const GUEST = ''

const createRecord = (overrides: Partial<StoredImageSizes> = {}): StoredImageSizes => ({
  ownerId: USER_A,
  simpleId: 'simple-1',
  url: 'chapter-1.xhtml',
  sizes: [{ url: 'images/cover.png', width: 800, height: 600 }],
  ...overrides,
})

describe('DexieImageSizeStorage', () => {
  const opened: WebStorage[] = []

  const create = () => {
    dbSeq += 1
    const instance = new WebStorage({ dbName: `image-size-storage-test-${dbSeq}` })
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

  it('round-trips image sizes through put and get', async () => {
    const { imageSize } = create()
    const item = createRecord()
    await imageSize.put(USER_A, item)
    await expect(imageSize.get(USER_A, item.simpleId, item.url)).resolves.toEqual({
      ...item,
      ownerId: USER_A,
      url: item.url,
    })
  })

  it('stores omitted url as empty string so the compound index includes the row', async () => {
    const { imageSize } = create()
    const item = createRecord({ url: undefined as unknown as string })
    await imageSize.put(USER_A, item)
    await expect(imageSize.get(USER_A, item.simpleId, '')).resolves.toMatchObject({
      simpleId: 'simple-1',
      ownerId: USER_A,
      url: '',
    })
  })

  it('isolates the same document across owners', async () => {
    const { imageSize } = create()
    await imageSize.put(USER_A, createRecord({ sizes: [{ url: 'a.png', width: 1, height: 1 }] }))
    await imageSize.put(USER_B, createRecord({ sizes: [{ url: 'b.png', width: 2, height: 2 }] }))
    await expect(imageSize.get(USER_A, 'simple-1', 'chapter-1.xhtml')).resolves.toMatchObject({
      ownerId: USER_A,
      sizes: [{ url: 'a.png', width: 1, height: 1 }],
    })
    await expect(imageSize.get(USER_B, 'simple-1', 'chapter-1.xhtml')).resolves.toMatchObject({
      ownerId: USER_B,
      sizes: [{ url: 'b.png', width: 2, height: 2 }],
    })
  })

  it('does not let one owner delete another owner row', async () => {
    const { imageSize } = create()
    await imageSize.put(USER_A, createRecord())
    await imageSize.delete(USER_B, 'simple-1', 'chapter-1.xhtml')
    await expect(imageSize.get(USER_A, 'simple-1', 'chapter-1.xhtml')).resolves.toMatchObject({
      simpleId: 'simple-1',
    })
    await imageSize.delete(USER_A, 'simple-1', 'chapter-1.xhtml')
    await expect(imageSize.get(USER_A, 'simple-1', 'chapter-1.xhtml')).resolves.toBeUndefined()
  })

  it('includes empty-owner rows when querying a signed-in owner', async () => {
    const { imageSize } = create()
    await imageSize.put(GUEST, createRecord({ url: 'guest-only.xhtml' }))
    await imageSize.put(GUEST, createRecord({ sizes: [{ url: 'guest.png', width: 10, height: 10 }] }))
    await imageSize.put(
      USER_A,
      createRecord({ sizes: [{ url: 'user.png', width: 20, height: 20 }] }),
    )

    await expect(imageSize.get(USER_A, 'simple-1', 'guest-only.xhtml')).resolves.toMatchObject({
      ownerId: '',
      url: 'guest-only.xhtml',
    })
    await expect(imageSize.get(USER_A, 'simple-1', 'chapter-1.xhtml')).resolves.toMatchObject({
      ownerId: USER_A,
      sizes: [{ url: 'user.png', width: 20, height: 20 }],
    })
    expect((await imageSize.listBySimpleId(USER_A, 'simple-1')).map((item) => item.url).sort()).toEqual([
      'chapter-1.xhtml',
      'guest-only.xhtml',
    ])
    await expect(imageSize.listBySimpleId(GUEST, 'simple-1')).resolves.toHaveLength(2)
  })

  it('lists rows of a book via [ownerId+simpleId+url] prefix', async () => {
    const { imageSize } = create()
    await imageSize.put(USER_A, createRecord({ url: 'ch-1.xhtml' }))
    await imageSize.put(USER_A, createRecord({ url: 'ch-2.xhtml' }))
    await imageSize.put(USER_A, createRecord({ simpleId: 'simple-2', url: 'ch-1.xhtml' }))
    await imageSize.put(USER_B, createRecord({ url: 'ch-1.xhtml' }))

    const found = await imageSize.listBySimpleId(USER_A, 'simple-1')
    expect(found.map((item) => item.url).sort()).toEqual(['ch-1.xhtml', 'ch-2.xhtml'])
  })

  it('deletes all rows of a book for one owner', async () => {
    const { imageSize } = create()
    await imageSize.put(USER_A, createRecord({ url: 'ch-1.xhtml' }))
    await imageSize.put(USER_A, createRecord({ url: 'ch-2.xhtml' }))
    await imageSize.put(USER_B, createRecord({ url: 'ch-1.xhtml' }))
    await imageSize.deleteBySimpleId(USER_A, 'simple-1')
    await expect(imageSize.listBySimpleId(USER_A, 'simple-1')).resolves.toEqual([])
    await expect(imageSize.get(USER_B, 'simple-1', 'ch-1.xhtml')).resolves.toMatchObject({
      ownerId: USER_B,
    })
  })

  it('skips put and get when simpleId is empty', async () => {
    const { imageSize } = create()
    await imageSize.put(USER_A, createRecord({ simpleId: '' }))
    await expect(imageSize.get(USER_A, '', 'chapter-1.xhtml')).resolves.toBeUndefined()
  })
})
