import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import type { Mark } from '@/services/mark/Mark'
import type { ReflowableContentRange } from '@foxycape/core/kernal/ContentRange'
import { WebStorage } from '@/storage/WebStorage'

let dbSeq = 0

const USER_A = 'user-a'
const USER_B = 'user-b'
const GUEST = ''

const contentRange: ReflowableContentRange = {
  kind: 'reflowable',
  start: { tagName: 'p', tagIndex: 0, textOffset: 0 },
  end: { tagName: 'p', tagIndex: 0, textOffset: 4 },
}

const createMark = (overrides: Partial<Mark> = {}): Mark => ({
  markId: 'mark-1',
  simpleId: 'book-1',
  type: 'drawline',
  text: 'hello',
  styleName: 'mark_pen',
  contentRange,
  url: 'chapter-1.xhtml',
  createdAt: Date.parse('2026-01-01T00:00:00.000Z'),
  updatedAt: Date.parse('2026-01-01T00:00:00.000Z'),
  ...overrides,
})

describe('DexieMarkStorage', () => {
  const opened: WebStorage[] = []

  const create = () => {
    dbSeq += 1
    const instance = new WebStorage({ dbName: `mark-storage-test-${dbSeq}` })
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

  it('round-trips a mark through put and get', async () => {
    const { mark } = create()
    const item = createMark()
    await mark.put(USER_A, item)
    await expect(mark.get(USER_A, item.markId)).resolves.toEqual({
      ...item,
      ownerId: USER_A,
      url: item.url,
    })
  })

  it('does not mutate the caller mark when filling empty url and ownerId', async () => {
    const { mark } = create()
    const item = createMark({ markId: 'pdf-1', url: undefined })
    await mark.put(GUEST, item)
    expect(item.url).toBeUndefined()
    expect('ownerId' in item).toBe(false)
    await expect(mark.get(GUEST, 'pdf-1')).resolves.toMatchObject({
      markId: 'pdf-1',
      ownerId: '',
      url: '',
    })
  })

  it('lists marks by ownerId, simpleId and url compound index', async () => {
    const { mark } = create()
    await mark.put(USER_A, createMark({ markId: 'a', url: 'ch-1.xhtml' }))
    await mark.put(USER_A, createMark({ markId: 'b', url: 'ch-2.xhtml' }))
    await mark.put(USER_A, createMark({ markId: 'c', simpleId: 'book-2', url: 'ch-1.xhtml' }))
    await mark.put(USER_B, createMark({ markId: 'a', url: 'ch-1.xhtml' }))

    const found = await mark.listByResourceAndUrl(USER_A, 'book-1', 'ch-1.xhtml')
    expect(found.map((item) => item.markId).sort()).toEqual(['a'])
  })

  it('lists all marks of a resource via [ownerId+simpleId+url] prefix', async () => {
    const { mark } = create()
    await mark.put(USER_A, createMark({ markId: 'a', url: 'ch-1.xhtml' }))
    await mark.put(USER_A, createMark({ markId: 'b', url: 'ch-2.xhtml' }))
    await mark.put(USER_A, createMark({ markId: 'c', simpleId: 'book-2', url: 'ch-1.xhtml' }))
    await mark.put(USER_A, createMark({ markId: 'd', url: undefined }))
    await mark.put(USER_B, createMark({ markId: 'e', url: 'ch-1.xhtml' }))

    const found = await mark.listByResource(USER_A, 'book-1')
    expect(found.map((item) => item.markId).sort()).toEqual(['a', 'b', 'd'])
  })

  it('lists marks by ownerId and type', async () => {
    const { mark } = create()
    await mark.put(USER_A, createMark({ markId: 'a', type: 'drawline' }))
    await mark.put(USER_A, createMark({ markId: 'b', type: 'note' }))
    await mark.put(USER_A, createMark({ markId: 'c', type: 'bookmark' }))
    await mark.put(USER_B, createMark({ markId: 'd', type: 'note' }))

    const found = await mark.listByType(USER_A, 'note')
    expect(found.map((item) => item.markId)).toEqual(['b'])
  })

  it('isolates the same markId across owners', async () => {
    const { mark } = create()
    await mark.put(USER_A, createMark({ text: 'from-a' }))
    await mark.put(USER_B, createMark({ text: 'from-b' }))
    await expect(mark.get(USER_A, 'mark-1')).resolves.toMatchObject({ text: 'from-a', ownerId: USER_A })
    await expect(mark.get(USER_B, 'mark-1')).resolves.toMatchObject({ text: 'from-b', ownerId: USER_B })
  })

  it('does not let one owner delete another owner mark', async () => {
    const { mark } = create()
    await mark.put(USER_A, createMark())
    await mark.delete(USER_B, 'mark-1')
    await expect(mark.get(USER_A, 'mark-1')).resolves.toMatchObject({ markId: 'mark-1' })
    await mark.delete(USER_A, 'mark-1')
    await expect(mark.get(USER_A, 'mark-1')).resolves.toBeUndefined()
  })

  it('includes empty-owner marks when querying a signed-in owner', async () => {
    const { mark } = create()
    await mark.put(GUEST, createMark({ markId: 'guest-only', text: 'guest hello' }))
    await mark.put(GUEST, createMark({ markId: 'shared', text: 'guest copy', type: 'note' }))
    await mark.put(USER_A, createMark({ markId: 'shared', text: 'user copy', type: 'note' }))

    await expect(mark.get(USER_A, 'guest-only')).resolves.toMatchObject({
      markId: 'guest-only',
      ownerId: '',
    })
    await expect(mark.get(USER_A, 'shared')).resolves.toMatchObject({
      text: 'user copy',
      ownerId: USER_A,
    })
    expect((await mark.listByResource(USER_A, 'book-1')).map((item) => item.markId).sort()).toEqual([
      'guest-only',
      'shared',
    ])
    expect((await mark.listByResourceAndUrl(USER_A, 'book-1', 'chapter-1.xhtml')).map((item) => item.markId).sort())
      .toEqual(['guest-only', 'shared'])
    expect((await mark.listByType(USER_A, 'drawline')).map((item) => item.markId)).toEqual(['guest-only'])

    const found = await mark.search({ ownerId: USER_A, keyword: 'hello', page: 1, pageSize: 10 })
    expect(found.marks.map((item) => item.markId)).toEqual(['guest-only'])
    await expect(mark.listByResource(GUEST, 'book-1')).resolves.toHaveLength(2)
    await expect(mark.get(GUEST, 'shared')).resolves.toMatchObject({ text: 'guest copy' })
  })

  it('treats empty ownerId as a valid IndexedDB index key', async () => {
    const { mark } = create()
    await mark.put(GUEST, createMark({ markId: 'g1' }))
    await mark.put(USER_A, createMark({ markId: 'g1' }))
    await expect(mark.get(GUEST, 'g1')).resolves.toMatchObject({ ownerId: '' })
    await expect(mark.listByResource(GUEST, 'book-1')).resolves.toHaveLength(1)
    await expect(mark.listByType('', 'drawline')).resolves.toHaveLength(1)
  })

  it('writes back serverTime after a successful sync', async () => {
    const { mark } = create()
    await mark.put(USER_A, createMark({ text: 'local' }))
    const local = await mark.get(USER_A, 'mark-1')
    expect(local?.serverTime ?? null).toBeFalsy()

    const serverTime = new Date('2026-08-26T02:00:00.000Z')
    await mark.put(USER_A, { ...local!, text: 'local', serverTime })
    const synced = await mark.get(USER_A, 'mark-1')
    expect(synced?.serverTime).toBeInstanceOf(Date)
    expect((synced?.serverTime as Date).toISOString()).toBe(serverTime.toISOString())
    expect(synced?.text).toBe('local')
  })

  it('replaces an existing mark with the same ownerId and markId', async () => {
    const { mark } = create()
    await mark.put(USER_A, createMark({ text: 'old' }))
    await mark.put(USER_A, createMark({ text: 'new' }))
    await expect(mark.get(USER_A, 'mark-1')).resolves.toMatchObject({ text: 'new' })
  })

  it('leaves kv data intact when writing marks', async () => {
    const storage = create()
    await storage.kv.set('books', 'id-1', { title: 'Foxy' })
    await storage.mark.put(USER_A, createMark())
    await expect(storage.kv.get('books', 'id-1')).resolves.toEqual({ title: 'Foxy' })
    await expect(storage.mark.get(USER_A, 'mark-1')).resolves.toMatchObject({ markId: 'mark-1' })
  })

  it('clears marks together with kv when dropDb is called', async () => {
    const storage = create()
    await storage.kv.set('books', 'id-1', { title: 'Foxy' })
    await storage.mark.put(USER_A, createMark())
    await storage.dropDb()
    await expect(storage.kv.get('books', 'id-1')).resolves.toBeNull()
    await expect(storage.mark.get(USER_A, 'mark-1')).resolves.toBeUndefined()
    await storage.mark.put(USER_A, createMark({ text: 'after-drop' }))
    await expect(storage.mark.get(USER_A, 'mark-1')).resolves.toMatchObject({ text: 'after-drop' })
  })

  it('searches marks by keyword, resource, type and page', async () => {
    const { mark } = create()
    await mark.put(USER_A, createMark({
      markId: 'a',
      text: 'alpha hello',
      type: 'drawline',
      url: 'ch-1.xhtml',
      updatedAt: Date.parse('2026-01-03T00:00:00.000Z'),
    }))
    await mark.put(USER_A, createMark({
      markId: 'b',
      text: 'bravo hello',
      type: 'note',
      url: 'ch-1.xhtml',
      updatedAt: Date.parse('2026-01-02T00:00:00.000Z'),
    }))
    await mark.put(USER_A, createMark({
      markId: 'c',
      text: 'charlie',
      type: 'drawline',
      url: 'ch-2.xhtml',
      updatedAt: Date.parse('2026-01-04T00:00:00.000Z'),
    }))
    await mark.put(USER_A, createMark({
      markId: 'd',
      text: 'delta world',
      simpleId: 'book-2',
      type: 'drawline',
      updatedAt: Date.parse('2026-01-05T00:00:00.000Z'),
    }))
    await mark.put(USER_B, createMark({
      markId: 'e',
      text: 'hello from b',
      type: 'drawline',
      updatedAt: Date.parse('2026-01-06T00:00:00.000Z'),
    }))

    const byKeyword = await mark.search({ ownerId: USER_A, keyword: 'HELLO', page: 1, pageSize: 10 })
    expect(byKeyword.total).toBe(2)
    expect(byKeyword.marks.map((item) => item.markId)).toEqual(['a', 'b'])

    const byResource = await mark.search({ ownerId: USER_A, keyword: '', page: 1, pageSize: 10 }, 'book-1')
    expect(byResource.total).toBe(3)
    expect(byResource.marks.map((item) => item.markId)).toEqual(['c', 'a', 'b'])

    const byUrl = await mark.search(
      { ownerId: USER_A, keyword: '', page: 1, pageSize: 10 },
      'book-1',
      'ch-1.xhtml',
    )
    expect(byUrl.marks.map((item) => item.markId).sort()).toEqual(['a', 'b'])

    const byType = await mark.search(
      { ownerId: USER_A, keyword: 'hello', page: 1, pageSize: 10 },
      'book-1',
      undefined,
      'note',
    )
    expect(byType.marks.map((item) => item.markId)).toEqual(['b'])

    const page1 = await mark.search({ ownerId: USER_A, keyword: '', page: 1, pageSize: 2 }, 'book-1')
    const page2 = await mark.search({ ownerId: USER_A, keyword: '', page: 2, pageSize: 2 }, 'book-1')
    expect(page1.total).toBe(3)
    expect(page1.marks.map((item) => item.markId)).toEqual(['c', 'a'])
    expect(page2.marks.map((item) => item.markId)).toEqual(['b'])
  })

  it('searches marks by text or note keyword', async () => {
    const { mark } = create()
    await mark.put(USER_A, createMark({
      markId: 'text-only',
      text: 'alpha hello',
      updatedAt: Date.parse('2026-01-03T00:00:00.000Z'),
    }))
    await mark.put(USER_A, createMark({
      markId: 'note-only',
      text: 'unrelated',
      notes: [{
        id: 'note-1',
        content: 'contains HELLO in note',
        createdAt: Date.parse('2026-01-02T00:00:00.000Z'),
        updatedAt: Date.parse('2026-01-02T00:00:00.000Z'),
      }],
      updatedAt: Date.parse('2026-01-02T00:00:00.000Z'),
    }))
    await mark.put(USER_A, createMark({
      markId: 'neither',
      text: 'charlie',
      notes: [{
        id: 'note-2',
        content: 'world',
        createdAt: Date.parse('2026-01-01T00:00:00.000Z'),
        updatedAt: Date.parse('2026-01-01T00:00:00.000Z'),
      }],
      updatedAt: Date.parse('2026-01-01T00:00:00.000Z'),
    }))

    const found = await mark.search({ ownerId: USER_A, keyword: 'HELLO', page: 1, pageSize: 10 })
    expect(found.total).toBe(2)
    expect(found.marks.map((item) => item.markId)).toEqual(['text-only', 'note-only'])

    const missed = await mark.search({ ownerId: USER_A, keyword: 'zzzz', page: 1, pageSize: 10 })
    expect(missed.total).toBe(0)
  })

  it('returns empty results after dispose', async () => {
    const storage = create()
    await storage.mark.put(USER_A, createMark())
    await storage.dispose()
    await expect(storage.mark.get(USER_A, 'mark-1')).resolves.toBeUndefined()
    await storage.mark.put(USER_A, createMark({ markId: 'mark-2' }))
    await expect(storage.mark.get(USER_A, 'mark-2')).resolves.toBeUndefined()
    await expect(storage.mark.listByResource(USER_A, 'book-1')).resolves.toEqual([])
    await expect(storage.mark.listByType(USER_A, 'drawline')).resolves.toEqual([])
    await expect(
      storage.mark.search({ ownerId: USER_A, keyword: '', page: 1, pageSize: 10 }),
    ).resolves.toEqual({ marks: [], total: 0 })
  })
})
