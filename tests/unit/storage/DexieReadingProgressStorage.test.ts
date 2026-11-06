import 'fake-indexeddb/auto'
import { Progress } from '@foxycape/core/kernal'
import { afterEach, describe, expect, it } from 'vitest'
import { WebStorage } from '@/storage/WebStorage'

let dbSeq = 0

const USER_A = 'user-a'
const USER_B = 'user-b'
const GUEST = ''

const createProgress = (current: number) => {
  const progress = new Progress(1, current)
  progress.location.url = 'chapter.xhtml'
  return progress
}

describe('DexieReadingProgressStorage', () => {
  const opened: WebStorage[] = []

  const create = () => {
    dbSeq += 1
    const instance = new WebStorage({ dbName: `reading-progress-storage-test-${dbSeq}` })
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

  it('round-trips progress through save and get', async () => {
    const { readingProgress } = create()
    await readingProgress.save(USER_A, 'simple-1', createProgress(0.4))
    const stored = await readingProgress.get(USER_A, 'simple-1')
    expect(stored).toMatchObject({
      ownerId: USER_A,
      simpleId: 'simple-1',
      total: 1,
      current: 0.4,
      location: { url: 'chapter.xhtml' },
    })
  })

  it('isolates the same book across owners', async () => {
    const { readingProgress } = create()
    await readingProgress.save(USER_A, 'simple-1', createProgress(0.2))
    await readingProgress.save(USER_B, 'simple-1', createProgress(0.8))
    await expect(readingProgress.get(USER_A, 'simple-1')).resolves.toMatchObject({
      ownerId: USER_A,
      current: 0.2,
    })
    await expect(readingProgress.get(USER_B, 'simple-1')).resolves.toMatchObject({
      ownerId: USER_B,
      current: 0.8,
    })
  })

  it('includes empty-owner rows when querying a signed-in owner', async () => {
    const { readingProgress } = create()
    await readingProgress.save(GUEST, 'simple-1', createProgress(0.3))
    await expect(readingProgress.get(USER_A, 'simple-1')).resolves.toMatchObject({
      ownerId: '',
      current: 0.3,
    })
    const listed = await readingProgress.listByOwner(USER_A)
    expect(listed).toEqual([
      expect.objectContaining({ ownerId: '', simpleId: 'simple-1', current: 0.3 }),
    ])
  })

  it('prefers the signed-in row when both owners have the same book', async () => {
    const { readingProgress } = create()
    await readingProgress.save(GUEST, 'simple-1', createProgress(0.1))
    await readingProgress.save(USER_A, 'simple-1', createProgress(0.6))
    await expect(readingProgress.get(USER_A, 'simple-1')).resolves.toMatchObject({
      ownerId: USER_A,
      current: 0.6,
    })
    const listed = await readingProgress.listByOwner(USER_A)
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ ownerId: USER_A, current: 0.6 })
  })

  it('deletes progress for one owner', async () => {
    const { readingProgress } = create()
    await readingProgress.save(USER_A, 'simple-1', createProgress(0.2))
    await readingProgress.save(USER_B, 'simple-1', createProgress(0.8))
    await readingProgress.delete(USER_A, 'simple-1')
    await expect(readingProgress.get(USER_A, 'simple-1')).resolves.toBeUndefined()
    await expect(readingProgress.get(USER_B, 'simple-1')).resolves.toMatchObject({
      ownerId: USER_B,
      current: 0.8,
    })
  })

  it('skips save and get when simpleId is empty', async () => {
    const { readingProgress } = create()
    await readingProgress.save(USER_A, '', createProgress(0.2))
    await expect(readingProgress.get(USER_A, '')).resolves.toBeUndefined()
    await expect(readingProgress.listByOwner(USER_A)).resolves.toEqual([])
  })
})
