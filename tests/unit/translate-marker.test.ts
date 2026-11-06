import { Language } from '@foxycape/core/kernal'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { describe, expect, it } from 'vitest'
import { HtmlTranslateMarker } from '@/mediaTypes/html/translate/HtmlTranslateMarker'
import type { ITranslateStorage, StoredTranslateMark } from '@/storage/ITranslateStorage'
import type { DataSearchOptions } from '@/storage/IStorage'
import type { IAccount } from '@/account'
import type { User } from '@/user/types'
import { buildTranslateMark, type TranslateMark } from '@/services/translator'

class MemoryTranslateStorage implements ITranslateStorage {
  readonly rows = new Map<string, StoredTranslateMark>()

  private rowKey = (ownerId: string, markId: string) => `${ownerId}\0${markId}`

  get = async (ownerId: string, markId: string) => this.rows.get(this.rowKey(ownerId, markId))

  put = async (ownerId: string, mark: StoredTranslateMark) => {
    this.rows.set(this.rowKey(ownerId, mark.markId), {
      ...mark,
      ownerId,
      results: [...(mark.results ?? [])],
    })
  }

  delete = async (ownerId: string, markId: string) => {
    this.rows.delete(this.rowKey(ownerId, markId))
  }

  listByOwner = async (ownerId: string) =>
    Array.from(this.rows.values()).filter((item) => item.ownerId === ownerId)

  listByResource = async (ownerId: string, resourceId: string) =>
    Array.from(this.rows.values()).filter(
      (item) => item.ownerId === ownerId && item.simpleId === resourceId,
    )

  listByResourceAndUrl = async () => []
  search = async (_options: DataSearchOptions) => ({ marks: [], total: 0 })
}

const zhHans = new Language('zh-Hans', 'Chinese (Simplified)', '简体中文', 'ltr')

const createAccount = (ownerId = 'user-a'): IAccount =>
  ({
    getUser: async () => ({ id: ownerId }) as User,
    getOwnerId: async () => ownerId,
  }) as IAccount

const createRenderer = (root: HTMLElement): IHtmlRenderer => {
  const doc = {
    url: 'ch.xhtml',
    getContentContainer: () => root,
  }
  return {
    owner: {
      context: { id: 'book-1', simpleId: 'book-1' },
      loggerFactory: {
        getLogger: () => ({ warn: () => {}, info: () => {}, debug: () => {}, error: () => {} }),
      },
      events: { emit: () => {}, on: () => {}, off: () => {} },
    },
    getDocuments: () => [doc],
    getDocument: (url: string) => (url === 'ch.xhtml' ? doc : undefined),
    progressTracker: {
      getPercentage: async () => 0.42,
    },
    navPointProvider: {
      getNavPoint: async () => ({ url: 'nav.xhtml', title: 'Chapter 1' }),
    },
  } as unknown as IHtmlRenderer
}

const createRange = (root: HTMLElement, text = 'hello') => {
  const paragraph = root.querySelector('p') ?? (() => {
    const p = document.createElement('p')
    p.textContent = text
    root.appendChild(p)
    return p
  })()
  const node = paragraph.firstChild!
  const range = document.createRange()
  range.setStart(node, 0)
  range.setEnd(node, Math.min(text.length, node.textContent?.length ?? 0))
  return range
}

describe('HtmlTranslateMarker', () => {
  it('describeSelection fills progress and nav without writing storage', async () => {
    const root = document.createElement('div')
    root.innerHTML = '<p>hello</p>'
    document.body.appendChild(root)
    const storage = new MemoryTranslateStorage()
    const marker = new HtmlTranslateMarker(createRenderer(root), storage, createAccount())
    await marker.initialize()
    const described = await marker.describeSelection(createRange(root), 'hello')
    expect(described?.url).toBe('ch.xhtml')
    expect(described?.progress).toBe(0.42)
    expect(described?.navUrl).toBe('nav.xhtml')
    expect(described?.navTitle).toBe('Chapter 1')
    expect(described?.pageNumber).toBeUndefined()
    expect(described?.results).toEqual([])
    expect(storage.rows.size).toBe(0)
    root.remove()
  })

  it('upserts the same engine and language and writes ownerId plus Language', async () => {
    const root = document.createElement('div')
    root.innerHTML = '<p>hello</p>'
    document.body.appendChild(root)
    const storage = new MemoryTranslateStorage()
    const marker = new HtmlTranslateMarker(createRenderer(root), storage, createAccount())
    const described = await marker.describeSelection(createRange(root), 'hello')
    expect(described).toBeTruthy()
    const first = await marker.upsertRecord({
      mark: described as TranslateMark,
      engine: 'edgemt',
      language: zhHans,
      translatedText: '你好',
    })
    const second = await marker.upsertRecord({
      mark: described as TranslateMark,
      engine: 'edgemt',
      language: zhHans,
      translatedText: '您好',
    })
    expect(first?.id).toBe(second?.id)
    expect(second?.translatedText).toBe('您好')
    expect(second?.language).toMatchObject({
      code: 'zh-Hans',
      title: 'Chinese (Simplified)',
      nativeTitle: '简体中文',
      dir: 'ltr',
    })
    const stored = await storage.get('user-a', described!.markId)
    expect(stored?.ownerId).toBe('user-a')
    expect(stored?.results).toHaveLength(1)
    expect(await marker.findRecord(described!.markId, 'edgemt', 'zh-Hans')).toMatchObject({
      translatedText: '您好',
    })
    root.remove()
  })

  it('emits DataChange on upsert and delete', async () => {
    const emitted: Array<{ name: string; payload: { dataType?: string; action?: string } }> = []
    const root = document.createElement('div')
    root.innerHTML = '<p>hello</p>'
    document.body.appendChild(root)
    const renderer = createRenderer(root)
    renderer.owner.events.emit = ((name: string, payload: { dataType?: string; action?: string }) => {
      emitted.push({ name, payload })
    }) as typeof renderer.owner.events.emit
    const storage = new MemoryTranslateStorage()
    const marker = new HtmlTranslateMarker(renderer, storage, createAccount())
    const described = await marker.describeSelection(createRange(root), 'hello')
    expect(described).toBeTruthy()
    await marker.upsertRecord({
      mark: described as TranslateMark,
      engine: 'edgemt',
      language: zhHans,
      translatedText: '你好',
    })
    expect(emitted.at(-1)).toMatchObject({
      name: 'dataChange',
      payload: { dataType: 'translate', action: 'create' },
    })
    await marker.upsertRecord({
      mark: described as TranslateMark,
      engine: 'edgemt',
      language: zhHans,
      translatedText: '您好',
    })
    expect(emitted.at(-1)).toMatchObject({
      payload: { dataType: 'translate', action: 'update' },
    })
    await marker.deleteMark(described!.markId)
    expect(emitted.at(-1)).toMatchObject({
      payload: { dataType: 'translate', action: 'delete' },
    })
    root.remove()
  })

  it('deletes one record and removes the mark when none remain', async () => {
    const root = document.createElement('div')
    root.innerHTML = '<p>hello</p>'
    document.body.appendChild(root)
    const storage = new MemoryTranslateStorage()
    const marker = new HtmlTranslateMarker(createRenderer(root), storage, createAccount())
    const described = await marker.describeSelection(createRange(root), 'hello')
    const first = await marker.upsertRecord({
      mark: described as TranslateMark,
      engine: 'edgemt',
      language: zhHans,
      translatedText: '你好',
    })
    const second = await marker.upsertRecord({
      mark: described as TranslateMark,
      engine: 'ai',
      language: zhHans,
      translatedText: '嗨',
    })
    expect(first && second).toBeTruthy()
    await marker.deleteRecord(described!.markId, first!.id)
    expect((await marker.getMark(described!.markId))?.results).toHaveLength(1)
    expect((await marker.getMark(described!.markId))?.results[0]?.id).toBe(second!.id)
    await marker.deleteRecord(described!.markId, second!.id)
    expect(await marker.getMark(described!.markId)).toBeUndefined()
    expect(await storage.get('user-a', described!.markId)).toBeUndefined()
    root.remove()
  })

  it('reuses location fields from an existing mark when there is no range', async () => {
    const storage = new MemoryTranslateStorage()
    const marker = new HtmlTranslateMarker(
      createRenderer(document.createElement('div')),
      storage,
      createAccount(),
    )
    const source = buildTranslateMark({
      markId: 'ignored',
      simpleId: 'book-1',
      text: 'hello',
      contentRange: {
        kind: 'reflowable',
        start: { tagName: 'p', tagIndex: 0, textOffset: 0 },
        end: { tagName: 'p', tagIndex: 0, textOffset: 5 },
      },
      url: 'ch.xhtml',
      navUrl: 'nav.xhtml',
      navTitle: 'Chapter 1',
      progress: 0.5,
    })
    const described = await marker.describeSelection(null, 'hello', source)
    expect(described?.url).toBe('ch.xhtml')
    expect(described?.navUrl).toBe('nav.xhtml')
    expect(described?.progress).toBe(0.5)
    expect(described?.markId).not.toBe('ignored')
  })
})
