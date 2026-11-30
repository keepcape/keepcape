import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { WebStorage } from '@/storage/WebStorage'

let dbSeq = 0

describe('reading background and glossary stores', () => {
  const opened: WebStorage[] = []

  const create = () => {
    dbSeq += 1
    const instance = new WebStorage({ dbName: `reading-background-storage-test-${dbSeq}` })
    opened.push(instance)
    return instance
  }

  afterEach(async () => {
    const instances = opened.splice(0)
    await Promise.all(instances.map(async (instance) => {
      try {
        await instance.dropDb()
      } catch {
        // The database may already be closed.
      }
      try {
        await instance.dispose()
      } catch {
        // Closing twice is harmless.
      }
    }))
  })

  it('stores one reading background per book and keeps a pre-login row visible', async () => {
    const storage = create()
    await storage.readingBackground.save('', {
      simpleId: 'book-1',
      synopsis: 'A story',
      background: '',
      errorCount: 0,
      updatedAt: 1,
    })

    const row = await storage.readingBackground.get('user-a', 'book-1')
    expect(row?.synopsis).toBe('A story')

    await storage.readingBackground.delete('', 'book-1')
    expect(await storage.readingBackground.get('user-a', 'book-1')).toBeUndefined()
  })

  it('stores a glossary per target language and deletes every language for one book', async () => {
    const storage = create()
    await storage.bookGlossary.save('user-a', {
      simpleId: 'book-1',
      to: 'zh-CN',
      revision: 1,
      extracted: true,
      entries: [],
    })
    await storage.bookGlossary.save('user-a', {
      simpleId: 'book-1',
      to: 'en',
      revision: 1,
      extracted: true,
      entries: [],
    })
    await storage.bookGlossary.save('user-a', {
      simpleId: 'book-2',
      to: 'zh-CN',
      revision: 1,
      extracted: true,
      entries: [],
    })

    await storage.bookGlossary.deleteByResource('user-a', 'book-1')

    expect(await storage.bookGlossary.get('user-a', 'book-1', 'zh-CN')).toBeUndefined()
    expect(await storage.bookGlossary.get('user-a', 'book-1', 'en')).toBeUndefined()
    expect((await storage.bookGlossary.get('user-a', 'book-2', 'zh-CN'))?.simpleId).toBe('book-2')
  })
})