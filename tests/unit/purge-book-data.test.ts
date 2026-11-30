import { describe, expect, it } from 'vitest'
import { purgeBookData, type PurgeBookStorage } from '@/bookshelf/purgeBookData'
import type { StoredLlmChat } from '@/storage/ILlmChatStorage'
import type { StoredMark } from '@/storage/IMarkStorage'

const owner = 'user-1'

const mark = (markId: string, simpleId: string, extra: Partial<StoredMark> = {}): StoredMark =>
  ({
    markId,
    simpleId,
    type: 'note',
    ...extra,
  }) as StoredMark

const chat = (id: string, simpleIds: string[]): StoredLlmChat =>
  ({
    id,
    type: 'chat',
    title: id,
    createdAt: 1,
    updatedAt: 1,
    scope: { simpleIds },
  }) as StoredLlmChat

const createStorage = () => {
  const marks = [
    mark('m-book', 'simple-a'),
    mark('m-simple', 'simple-a', { type: 'favorite', filePath: 'collected-images/a.jpg' }),
    mark('m-other', 'simple-b'),
  ]
  const translates = [
    { markId: 't-book', simpleId: 'simple-a' },
    { markId: 't-other', simpleId: 'simple-b' },
  ]
  const explains = [{ markId: 'e-book', simpleId: 'simple-a' }]
  const lookups = [{ markId: 'l-book', simpleId: 'simple-a' }]
  const summaries = [
    { id: 'seg-1', segmentId: 'seg-1', simpleId: 'simple-a' },
    { id: 'seg-2', segmentId: 'seg-2', simpleId: 'simple-b' },
  ]
  const fulltext = [
    { cacheKey: 'cache-a', simpleId: 'simple-a' },
    { cacheKey: 'cache-b', simpleId: 'simple-b' },
  ]
  const chats = [chat('only-a', ['simple-a']), chat('shared', ['simple-a', 'simple-b'])]
  const messages = [{ id: 'msg-1', chatId: 'only-a' }]
  const progress = new Map<string, unknown>([
    ['simple-a', { current: 0.2 }],
    ['simple-b', { current: 0.4 }],
  ])
  const kv = new Map<string, Map<string, unknown>>([
    ['readingsession', new Map([['simple-a', { lastSession: {} }]])],
    ['resumehook', new Map([['simple-a', { text: 'hook' }]])],
  ])
  const glossaries = [
    { simpleId: 'simple-a', to: 'zh' },
    { simpleId: 'simple-b', to: 'zh' },
  ]
  const backgrounds = new Map<string, unknown>([
    ['simple-a', { synopsis: 'a' }],
    ['simple-b', { synopsis: 'b' }],
  ])
  const deletedFiles: string[] = []
  const deletedImages: string[] = []
  const deletedMarks: string[] = []
  const deletedMessages: string[][] = []
  const deletedChats: string[] = []

  const bySimpleId = <T extends { simpleId?: string; resourceId?: string }>(rows: T[], simpleId: string) =>
    rows.filter((row) => (row.simpleId ?? row.resourceId) === simpleId)

  const storage = {
    mark: {
      listByResource: async (_ownerId: string, simpleId: string) => bySimpleId(marks, simpleId),
      delete: async (_ownerId: string, markId: string) => {
        deletedMarks.push(markId)
        const index = marks.findIndex((row) => row.markId === markId)
        if (index >= 0) {
          marks.splice(index, 1)
        }
      },
    },
    translate: {
      listByResource: async (_ownerId: string, simpleId: string) => bySimpleId(translates, simpleId),
      delete: async (_ownerId: string, markId: string) => {
        const index = translates.findIndex((row) => row.markId === markId)
        if (index >= 0) {
          translates.splice(index, 1)
        }
      },
    },
    explain: {
      listByResource: async (_ownerId: string, simpleId: string) => bySimpleId(explains, simpleId),
      delete: async (_ownerId: string, markId: string) => {
        const index = explains.findIndex((row) => row.markId === markId)
        if (index >= 0) {
          explains.splice(index, 1)
        }
      },
    },
    lookup: {
      listByResource: async (_ownerId: string, simpleId: string) => bySimpleId(lookups, simpleId),
      delete: async (_ownerId: string, markId: string) => {
        const index = lookups.findIndex((row) => row.markId === markId)
        if (index >= 0) {
          lookups.splice(index, 1)
        }
      },
    },
    segmentSummary: {
      listByResource: async (_ownerId: string, simpleId: string) =>
        summaries.filter((row) => row.simpleId === simpleId),
      delete: async (_ownerId: string, simpleId: string, segmentId: string) => {
        const index = summaries.findIndex(
          (row) => row.simpleId === simpleId && row.segmentId === segmentId,
        )
        if (index >= 0) {
          summaries.splice(index, 1)
        }
      },
    },
    fulltextTranslation: {
      listByResource: async (_ownerId: string, simpleId: string) =>
        fulltext.filter((row) => row.simpleId === simpleId),
      delete: async (_ownerId: string, cacheKey: string) => {
        const index = fulltext.findIndex((row) => row.cacheKey === cacheKey)
        if (index >= 0) {
          fulltext.splice(index, 1)
        }
      },
    },
    llmChat: {
      listByResource: async (_ownerId: string, simpleId: string) =>
        chats.filter((row) => row.scope.simpleIds.includes(simpleId)),
      listMessages: async (_ownerId: string, chatId: string) =>
        messages.filter((row) => row.chatId === chatId),
      deleteMessages: async (_ownerId: string, messageIds: string[]) => {
        deletedMessages.push(messageIds)
      },
      deleteChat: async (_ownerId: string, chatId: string) => {
        deletedChats.push(chatId)
        const index = chats.findIndex((row) => row.id === chatId)
        if (index >= 0) {
          chats.splice(index, 1)
        }
      },
      putChat: async (_ownerId: string, next: StoredLlmChat) => {
        const index = chats.findIndex((row) => row.id === next.id)
        if (index >= 0) {
          chats[index] = next
        }
      },
      deleteLastChat: async () => undefined,
    },
    readingProgress: {
      delete: async (_ownerId: string, simpleId: string) => {
        progress.delete(simpleId)
      },
    },
    readingBackground: {
      delete: async (_ownerId: string, simpleId: string) => {
        backgrounds.delete(simpleId)
      },
    },
    bookGlossary: {
      deleteByResource: async (_ownerId: string, simpleId: string) => {
        for (let index = glossaries.length - 1; index >= 0; index -= 1) {
          if (glossaries[index]?.simpleId === simpleId) {
            glossaries.splice(index, 1)
          }
        }
      },
    },
    kv: {
      getAll: async <T>(tableName: string) =>
        (kv.get(tableName) ?? new Map()) as Map<string, T>,
      delete: async (tableName: string, key: string) => {
        kv.get(tableName)?.delete(key)
      },
    },
  } as unknown as PurgeBookStorage

  return {
    storage,
    marks,
    translates,
    explains,
    lookups,
    summaries,
    fulltext,
    chats,
    progress,
    backgrounds,
    glossaries,
    kv,
    deletedFiles,
    deletedImages,
    deletedMarks,
    deletedMessages,
    deletedChats,
  }
}

describe('purgeBookData', () => {
  it('removes this book’s marks, translations, progress, and glossary', async () => {
    const state = createStorage()
    await purgeBookData(
      { simpleId: 'simple-a' },
      {
        ownerId: owner,
        storage: state.storage,
        deleteCollectedImage: async (filePath) => {
          if (filePath) {
            state.deletedImages.push(filePath)
          }
        },
        deleteFile: async (path) => {
          state.deletedFiles.push(path)
        },
      },
    )

    expect(state.marks.map((row) => row.markId)).toEqual(['m-other'])
    expect(state.translates.map((row) => row.markId)).toEqual(['t-other'])
    expect(state.explains).toEqual([])
    expect(state.lookups).toEqual([])
    expect(state.summaries.map((row) => row.segmentId)).toEqual(['seg-2'])
    expect(state.fulltext.map((row) => row.cacheKey)).toEqual(['cache-b'])
    expect(state.progress.has('simple-a')).toBe(false)
    expect(state.progress.has('simple-b')).toBe(true)
    expect(state.backgrounds.has('simple-a')).toBe(false)
    expect(state.backgrounds.has('simple-b')).toBe(true)
    expect(state.glossaries.map((row) => row.simpleId)).toEqual(['simple-b'])
    expect(state.kv.get('readingsession')?.has('simple-a')).toBe(false)
    expect(state.kv.get('resumehook')?.has('simple-a')).toBe(false)
    expect(state.deletedImages).toEqual(['collected-images/a.jpg'])
    expect(state.deletedFiles).toContain('fulltext-translate/cache-a.json')
    expect(state.deletedChats).toContain('only-a')
    expect(state.deletedMessages[0]).toEqual(['msg-1'])
    expect(state.chats.find((row) => row.id === 'shared')?.scope.simpleIds).toEqual(['simple-b'])
    expect(state.deletedMarks.filter((id) => id === 'm-book').length).toBe(2)
  })
})