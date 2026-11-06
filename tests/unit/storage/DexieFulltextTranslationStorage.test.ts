import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import type { StoredFulltextTranslation } from '@/storage/IFulltextTranslationStorage'
import { WebStorage } from '@/storage/WebStorage'

let dbSeq = 0

const USER_A = 'user-a'
const USER_B = 'user-b'
const GUEST = ''

const createRow = (
  overrides: Partial<StoredFulltextTranslation> = {},
): StoredFulltextTranslation => ({
  cacheKey: 'cache-1',
  simpleId: 'book-1',
  docUrl: 'ch-1.xhtml',
  to: 'zh-CN',
  type: 'ai',
  contentType: 'text',
  platformId: 'openai',
  model: 'gpt',
  segments: [{ key: '0', translatedText: '你好' }],
  ...overrides,
})

describe('DexieFulltextTranslationStorage', () => {
  const opened: WebStorage[] = []

  const create = () => {
    dbSeq += 1
    const instance = new WebStorage({ dbName: `fulltext-storage-test-${dbSeq}` })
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

  it('round-trips a translation through put and get', async () => {
    const { fulltextTranslation } = create()
    const item = createRow()
    await fulltextTranslation.put(USER_A, item)
    await expect(fulltextTranslation.get(USER_A, item.cacheKey)).resolves.toEqual({
      ...item,
      ownerId: USER_A,
    })
  })

  it('stores omitted query columns as empty strings', async () => {
    const { fulltextTranslation } = create()
    const item = createRow({
      cacheKey: 'toc-1',
      contentType: 'toc',
      docUrl: undefined,
      to: undefined,
      type: undefined,
      platformId: undefined,
      model: undefined,
      segments: undefined,
    })
    await fulltextTranslation.put(GUEST, item)
    expect(item.docUrl).toBeUndefined()
    expect(item.segments).toBeUndefined()
    await expect(fulltextTranslation.get(GUEST, 'toc-1')).resolves.toMatchObject({
      ownerId: '',
      docUrl: '',
      to: '',
      type: '',
      platformId: '',
      model: '',
      contentType: 'toc',
      segments: [],
    })
  })

  it('lists translations by book, chapter, language and platform', async () => {
    const { fulltextTranslation } = create()
    await fulltextTranslation.put(USER_A, createRow({ cacheKey: 'a', docUrl: 'ch-1.xhtml', to: 'zh-CN', type: 'ai' }))
    await fulltextTranslation.put(USER_A, createRow({ cacheKey: 'b', docUrl: 'ch-2.xhtml', to: 'en', type: 'edgemt' }))
    await fulltextTranslation.put(
      USER_A,
      createRow({ cacheKey: 'toc', contentType: 'toc', docUrl: '', to: 'zh-CN', type: 'ai', segments: [] }),
    )
    await fulltextTranslation.put(USER_A, createRow({ cacheKey: 'other', simpleId: 'book-2' }))
    await fulltextTranslation.put(USER_B, createRow({ cacheKey: 'foreign' }))

    const byBook = await fulltextTranslation.listByResource(USER_A, 'book-1')
    expect(byBook.map((item) => item.cacheKey).sort()).toEqual(['a', 'b', 'toc'])

    const byChapter = await fulltextTranslation.listByResourceAndUrl(USER_A, 'book-1', 'ch-1.xhtml')
    expect(byChapter.map((item) => item.cacheKey)).toEqual(['a'])

    const byLanguage = await fulltextTranslation.listByResourceAndLanguage(USER_A, 'book-1', 'zh-CN')
    expect(byLanguage.map((item) => item.cacheKey).sort()).toEqual(['a', 'toc'])

    const byType = await fulltextTranslation.listByResourceAndType(USER_A, 'book-1', 'edgemt')
    expect(byType.map((item) => item.cacheKey)).toEqual(['b'])

    const byContentType = await fulltextTranslation.listByResourceAndContentType(USER_A, 'book-1', 'toc')
    expect(byContentType.map((item) => item.cacheKey)).toEqual(['toc'])
  })

  it('includes empty-owner rows when querying a signed-in owner', async () => {
    const { fulltextTranslation } = create()
    await fulltextTranslation.put(GUEST, createRow({ cacheKey: 'guest-only' }))
    await fulltextTranslation.put(GUEST, createRow({ cacheKey: 'shared', segments: [{ key: '0', translatedText: 'guest' }] }))
    await fulltextTranslation.put(USER_A, createRow({ cacheKey: 'shared', segments: [{ key: '0', translatedText: 'user' }] }))

    const listed = await fulltextTranslation.listByOwner(USER_A)
    expect(listed.map((item) => item.cacheKey).sort()).toEqual(['guest-only', 'shared'])
    await expect(fulltextTranslation.get(USER_A, 'shared')).resolves.toMatchObject({
      ownerId: USER_A,
      segments: [{ key: '0', translatedText: 'user' }],
    })
  })

  it('does not let one owner delete another owner row', async () => {
    const { fulltextTranslation } = create()
    await fulltextTranslation.put(USER_A, createRow())
    await fulltextTranslation.delete(USER_B, 'cache-1')
    await expect(fulltextTranslation.get(USER_A, 'cache-1')).resolves.toMatchObject({ cacheKey: 'cache-1' })
    await fulltextTranslation.delete(USER_A, 'cache-1')
    await expect(fulltextTranslation.get(USER_A, 'cache-1')).resolves.toBeUndefined()
  })
})
