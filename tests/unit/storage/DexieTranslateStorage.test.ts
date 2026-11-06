import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import type { ReflowableContentRange } from '@foxycape/core/kernal/ContentRange'
import { WebStorage } from '@/storage/WebStorage'
import {
  TranslateMarkType,
  TranslateMarkStyleName,
  type TranslateMark,
} from '@/services/translator'

let dbSeq = 0

const USER_A = 'user-a'
const USER_B = 'user-b'
const GUEST = ''

const contentRange: ReflowableContentRange = {
  kind: 'reflowable',
  start: { tagName: 'p', tagIndex: 0, textOffset: 0 },
  end: { tagName: 'p', tagIndex: 0, textOffset: 4 },
}

const createTranslateMark = (overrides: Partial<TranslateMark> = {}): TranslateMark => ({
  markId: 'tm-1',
  simpleId: 'book-1',
  type: TranslateMarkType,
  text: 'hello',
  styleName: TranslateMarkStyleName,
  contentRange,
  url: 'chapter-1.xhtml',
  results: [
    {
      id: 'r1',
      engine: 'edgemt',
      language: { code: 'zh-Hans', title: 'Chinese (Simplified)', nativeTitle: '简体中文', dir: 'ltr' },
      translatedText: '你好',
      updatedAt: Date.parse('2026-01-01T00:00:00.000Z'),
    },
  ],
  createdAt: Date.parse('2026-01-01T00:00:00.000Z'),
  updatedAt: Date.parse('2026-01-01T00:00:00.000Z'),
  ...overrides,
})

describe('DexieTranslateStorage', () => {
  const opened: WebStorage[] = []

  const create = () => {
    dbSeq += 1
    const instance = new WebStorage({ dbName: `translate-storage-test-${dbSeq}` })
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

  it('round-trips a translate mark through put and get', async () => {
    const { translate } = create()
    const item = createTranslateMark()
    await translate.put(USER_A, item)
    await expect(translate.get(USER_A, item.markId)).resolves.toEqual({
      ...item,
      ownerId: USER_A,
      url: item.url,
    })
  })

  it('does not mutate the caller mark when filling empty url and ownerId', async () => {
    const { translate } = create()
    const item = createTranslateMark({ markId: 'pdf-1', url: undefined })
    await translate.put(GUEST, item)
    expect(item.url).toBeUndefined()
    expect('ownerId' in item).toBe(false)
    await expect(translate.get(GUEST, 'pdf-1')).resolves.toMatchObject({
      markId: 'pdf-1',
      ownerId: '',
      url: '',
    })
  })

  it('includes empty-owner translates when querying a signed-in owner', async () => {
    const { translate } = create()
    await translate.put(GUEST, createTranslateMark({ markId: 'guest-only', text: 'guest hello' }))
    await translate.put(GUEST, createTranslateMark({ markId: 'shared', text: 'guest copy' }))
    await translate.put(USER_A, createTranslateMark({ markId: 'shared', text: 'user copy' }))

    await expect(translate.get(USER_A, 'guest-only')).resolves.toMatchObject({
      markId: 'guest-only',
      ownerId: '',
    })
    await expect(translate.get(USER_A, 'shared')).resolves.toMatchObject({
      text: 'user copy',
      ownerId: USER_A,
    })
    expect((await translate.listByResource(USER_A, 'book-1')).map((item) => item.markId).sort()).toEqual([
      'guest-only',
      'shared',
    ])
    expect(
      (await translate.listByResourceAndUrl(USER_A, 'book-1', 'chapter-1.xhtml'))
        .map((item) => item.markId)
        .sort(),
    ).toEqual(['guest-only', 'shared'])

    const found = await translate.search({ ownerId: USER_A, keyword: 'hello', page: 1, pageSize: 10 })
    expect(found.marks.map((item) => item.markId)).toEqual(['guest-only'])
    await expect(translate.listByResource(GUEST, 'book-1')).resolves.toHaveLength(2)
    await expect(translate.get(GUEST, 'shared')).resolves.toMatchObject({ text: 'guest copy' })
  })

  it('lists translates by ownerId, simpleId and url compound index', async () => {
    const { translate } = create()
    await translate.put(USER_A, createTranslateMark({ markId: 'a', url: 'ch-1.xhtml' }))
    await translate.put(USER_A, createTranslateMark({ markId: 'b', url: 'ch-2.xhtml' }))
    await translate.put(USER_A, createTranslateMark({ markId: 'c', simpleId: 'book-2', url: 'ch-1.xhtml' }))
    await translate.put(USER_B, createTranslateMark({ markId: 'a', url: 'ch-1.xhtml' }))

    const found = await translate.listByResourceAndUrl(USER_A, 'book-1', 'ch-1.xhtml')
    expect(found.map((item) => item.markId).sort()).toEqual(['a'])
  })

  it('lists all translates of a resource via [ownerId+simpleId+url] prefix', async () => {
    const { translate } = create()
    await translate.put(USER_A, createTranslateMark({ markId: 'a', url: 'ch-1.xhtml' }))
    await translate.put(USER_A, createTranslateMark({ markId: 'b', url: 'ch-2.xhtml' }))
    await translate.put(USER_A, createTranslateMark({ markId: 'c', simpleId: 'book-2', url: 'ch-1.xhtml' }))
    await translate.put(USER_A, createTranslateMark({ markId: 'd', url: undefined }))
    await translate.put(USER_B, createTranslateMark({ markId: 'e', url: 'ch-1.xhtml' }))

    const found = await translate.listByResource(USER_A, 'book-1')
    expect(found.map((item) => item.markId).sort()).toEqual(['a', 'b', 'd'])
  })

  it('isolates the same markId across owners', async () => {
    const { translate } = create()
    await translate.put(USER_A, createTranslateMark({ text: 'from-a' }))
    await translate.put(USER_B, createTranslateMark({ text: 'from-b' }))
    await expect(translate.get(USER_A, 'tm-1')).resolves.toMatchObject({ text: 'from-a', ownerId: USER_A })
    await expect(translate.get(USER_B, 'tm-1')).resolves.toMatchObject({ text: 'from-b', ownerId: USER_B })
  })

  it('does not let one owner delete another owner translate', async () => {
    const { translate } = create()
    await translate.put(USER_A, createTranslateMark())
    await translate.delete(USER_B, 'tm-1')
    await expect(translate.get(USER_A, 'tm-1')).resolves.toMatchObject({ markId: 'tm-1' })
    await translate.delete(USER_A, 'tm-1')
    await expect(translate.get(USER_A, 'tm-1')).resolves.toBeUndefined()
  })

  it('leaves mark and kv data intact when writing translates', async () => {
    const storage = create()
    await storage.kv.set('books', 'id-1', { title: 'Foxy' })
    await storage.mark.put(USER_A, {
      markId: 'mark-1',
      simpleId: 'book-1',
      type: 'drawline',
      text: 'hello',
      styleName: 'mark_pen',
      contentRange,
      url: 'chapter-1.xhtml',
      createdAt: Date.parse('2026-01-01T00:00:00.000Z'),
      updatedAt: Date.parse('2026-01-01T00:00:00.000Z'),
    })
    await storage.translate.put(USER_A, createTranslateMark())
    await expect(storage.kv.get('books', 'id-1')).resolves.toEqual({ title: 'Foxy' })
    await expect(storage.mark.get(USER_A, 'mark-1')).resolves.toMatchObject({ markId: 'mark-1' })
    await expect(storage.translate.get(USER_A, 'tm-1')).resolves.toMatchObject({ markId: 'tm-1' })
  })

  it('searches translates by source or translated text', async () => {
    const { translate } = create()
    await translate.put(USER_A, createTranslateMark({
      markId: 'a',
      text: 'alpha hello',
      results: [],
      updatedAt: Date.parse('2026-01-03T00:00:00.000Z'),
    }))
    await translate.put(USER_A, createTranslateMark({
      markId: 'b',
      text: 'unrelated',
      results: [{
        id: 'r2',
        engine: 'ai',
        language: { code: 'zh-Hans', title: 'Chinese (Simplified)' },
        translatedText: 'contains HELLO in result',
        updatedAt: Date.parse('2026-01-02T00:00:00.000Z'),
      }],
      updatedAt: Date.parse('2026-01-02T00:00:00.000Z'),
    }))
    await translate.put(USER_A, createTranslateMark({
      markId: 'c',
      text: 'charlie',
      results: [],
      updatedAt: Date.parse('2026-01-01T00:00:00.000Z'),
    }))

    const found = await translate.search({ ownerId: USER_A, keyword: 'HELLO', page: 1, pageSize: 10 })
    expect(found.total).toBe(2)
    expect(found.marks.map((item) => item.markId)).toEqual(['a', 'b'])
  })

  it('returns empty results after dispose', async () => {
    const storage = create()
    await storage.translate.put(USER_A, createTranslateMark())
    await storage.dispose()
    await expect(storage.translate.get(USER_A, 'tm-1')).resolves.toBeUndefined()
    await storage.translate.put(USER_A, createTranslateMark({ markId: 'tm-2' }))
    await expect(storage.translate.get(USER_A, 'tm-2')).resolves.toBeUndefined()
    await expect(storage.translate.listByResource(USER_A, 'book-1')).resolves.toEqual([])
    await expect(
      storage.translate.search({ ownerId: USER_A, keyword: '', page: 1, pageSize: 10 }),
    ).resolves.toEqual({ marks: [], total: 0 })
  })
})
