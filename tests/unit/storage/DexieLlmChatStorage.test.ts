import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import type { LlmChat, LlmMessage } from '@/ai/chat/types'
import { WebStorage } from '@/storage/WebStorage'

let dbSeq = 0
const USER_A = 'user-a'
const USER_B = 'user-b'
const GUEST = ''

const createChat = (overrides: Partial<LlmChat> = {}): LlmChat => ({
  id: 'chat-1',
  type: 'chat',
  title: 'Hello',
  createdAt: 1,
  updatedAt: 2,
  scope: { simpleIds: ['doc-1'] },
  ...overrides,
})

const createMessage = (overrides: Partial<LlmMessage> = {}): LlmMessage => ({
  id: 'msg-1',
  chatId: 'chat-1',
  createdAt: 1,
  role: 'user',
  input: 'What is this?',
  content: '',
  state: 'done',
  ...overrides,
})

describe('DexieLlmChatStorage', () => {
  const opened: WebStorage[] = []

  const create = () => {
    dbSeq += 1
    const instance = new WebStorage({ dbName: `llm-chat-storage-test-${dbSeq}` })
    opened.push(instance)
    return instance
  }

  afterEach(async () => {
    const instances = opened.splice(0)
    await Promise.all(
      instances.map(async (instance) => {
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
      }),
    )
  })

  it('round-trips a chat through put and get', async () => {
    const { llmChat } = create()
    const item = createChat()
    await llmChat.putChat(USER_A, item)
    await expect(llmChat.getChat(USER_A, item.id)).resolves.toMatchObject({
      id: item.id,
      title: 'Hello',
      ownerId: USER_A,
    })
  })

  it('lists chats by scoped simpleId', async () => {
    const { llmChat } = create()
    await llmChat.putChat(USER_A, createChat({ id: 'c1', scope: { simpleIds: ['doc-1'] } }))
    await llmChat.putChat(USER_A, createChat({ id: 'c2', scope: { simpleIds: ['doc-2'] } }))
    await llmChat.putChat(USER_A, createChat({ id: 'c3', scope: { simpleIds: ['doc-3'] } }))
    await llmChat.putChat(USER_B, createChat({ id: 'c4', scope: { simpleIds: ['doc-1'] } }))

    const rows = await llmChat.listByResource(USER_A, 'doc-1')
    expect(rows.map((item) => item.id).sort()).toEqual(['c1'])
  })

  it('searches title and message content', async () => {
    const { llmChat } = create()
    await llmChat.putChat(USER_A, createChat({ id: 'c1', title: 'Budget notes' }))
    await llmChat.putChat(USER_A, createChat({ id: 'c2', title: 'Other' }))
    await llmChat.putMessage(
      USER_A,
      createMessage({ id: 'm1', chatId: 'c2', input: 'compound interest' }),
    )

    const byTitle = await llmChat.search({ ownerId: USER_A, keyword: 'budget', page: 1, pageSize: 10 })
    expect(byTitle.chats.map((item) => item.id)).toEqual(['c1'])

    const byMessage = await llmChat.search({
      ownerId: USER_A,
      keyword: 'interest',
      page: 1,
      pageSize: 10,
    })
    expect(byMessage.chats.map((item) => item.id)).toEqual(['c2'])
    expect(byMessage.hits).toEqual([
      expect.objectContaining({
        chatId: 'c2',
        messageId: 'm1',
        occurrence: 0,
        snippet: expect.stringContaining('interest'),
      }),
    ])
  })

  it('returns one hit per keyword occurrence, including multipart text', async () => {
    const { llmChat } = create()
    await llmChat.putChat(USER_A, createChat({ id: 'c1', title: 'Notes' }))
    await llmChat.putMessage(
      USER_A,
      createMessage({
        id: 'm1',
        chatId: 'c1',
        role: 'assistant',
        input: [
          { type: 'text', text: 'alpha target near the start' },
          { type: 'image_url', image_url: { url: 'https://example.com/target.png' } },
        ],
        content: 'later the target shows up again',
      }),
    )

    const found = await llmChat.search({ ownerId: USER_A, keyword: 'Target', page: 1, pageSize: 10 })
    expect(found.chats.map((item) => item.id)).toEqual(['c1'])
    expect(found.hits?.map((hit) => hit.occurrence)).toEqual([0])
    expect(found.hits?.[0]?.snippet).toContain('later')
    expect(found.hits?.every((hit) => !hit.snippet.includes('example.com'))).toBe(true)
    expect(found.hits?.every((hit) => !hit.snippet.includes('alpha'))).toBe(true)
  })

  it('includes empty-owner chats when querying a signed-in owner', async () => {
    const { llmChat } = create()
    await llmChat.putChat(GUEST, createChat({
      id: 'guest-only',
      title: 'Guest notes',
      updatedAt: 4,
      scope: { simpleIds: ['doc-1'] },
    }))
    await llmChat.putChat(GUEST, createChat({
      id: 'shared',
      title: 'Guest copy',
      updatedAt: 3,
      scope: { simpleIds: ['doc-1'] },
    }))
    await llmChat.putChat(USER_A, createChat({
      id: 'shared',
      title: 'User copy',
      updatedAt: 5,
      scope: { simpleIds: ['doc-1'] },
    }))
    await llmChat.putMessage(GUEST, createMessage({
      id: 'gm1',
      chatId: 'guest-only',
      input: 'compound interest',
    }))
    await llmChat.saveLastChatId(GUEST, 'doc-1', 'guest-only')

    await expect(llmChat.getChat(USER_A, 'guest-only')).resolves.toMatchObject({
      id: 'guest-only',
      ownerId: '',
    })
    await expect(llmChat.getChat(USER_A, 'shared')).resolves.toMatchObject({
      title: 'User copy',
      ownerId: USER_A,
    })
    await expect(llmChat.getMessage(USER_A, 'gm1')).resolves.toMatchObject({ id: 'gm1', ownerId: '' })
    await expect(llmChat.listMessages(USER_A, 'guest-only')).resolves.toHaveLength(1)
    await expect(llmChat.getLastChatId(USER_A, 'doc-1')).resolves.toBe('guest-only')

    const listed = await llmChat.listByResource(USER_A, 'doc-1')
    expect(listed.map((item) => item.id)).toEqual(['shared', 'guest-only'])

    const found = await llmChat.search({ ownerId: USER_A, keyword: 'interest', page: 1, pageSize: 10 })
    expect(found.chats.map((item) => item.id)).toEqual(['guest-only'])

    await expect(llmChat.listByResource(GUEST, 'doc-1')).resolves.toHaveLength(2)
    await expect(llmChat.getChat(GUEST, 'shared')).resolves.toMatchObject({ title: 'Guest copy' })
    await expect(llmChat.getLastChatId(USER_B, 'doc-1')).resolves.toBe('guest-only')
  })

  it('stores last chat id per resource', async () => {
    const { llmChat } = create()
    await llmChat.saveLastChatId(USER_A, 'doc-1', 'chat-9')
    await expect(llmChat.getLastChatId(USER_A, 'doc-1')).resolves.toBe('chat-9')
    await expect(llmChat.getLastChatId(USER_B, 'doc-1')).resolves.toBeUndefined()
  })

  it('lists user messages before tied assistant replies', async () => {
    const { llmChat } = create()
    await llmChat.putMessage(
      USER_A,
      createMessage({
        id: 'aaa-assistant',
        chatId: 'c1',
        role: 'assistant',
        createdAt: 10,
        inputMessageId: 'zzz-user',
        content: 'answer',
      }),
    )
    await llmChat.putMessage(
      USER_A,
      createMessage({
        id: 'zzz-user',
        chatId: 'c1',
        role: 'user',
        createdAt: 10,
        input: 'question',
      }),
    )
    const rows = await llmChat.listMessages(USER_A, 'c1')
    expect(rows.map((item) => item.role)).toEqual(['user', 'assistant'])
  })

  it('deletes chat messages and resource links', async () => {
    const { llmChat } = create()
    await llmChat.putChat(
      USER_A,
      createChat({ id: 'c1', scope: { simpleIds: ['doc-1'] } }),
    )
    await llmChat.putMessage(USER_A, createMessage({ id: 'm1', chatId: 'c1' }))
    await llmChat.saveLastChatId(USER_A, 'doc-1', 'c1')
    await llmChat.deleteChat(USER_A, 'c1')
    await expect(llmChat.getChat(USER_A, 'c1')).resolves.toBeUndefined()
    await expect(llmChat.getMessage(USER_A, 'm1')).resolves.toBeUndefined()
    await expect(llmChat.listByResource(USER_A, 'doc-1')).resolves.toEqual([])
    await expect(llmChat.getLastChatId(USER_A, 'doc-1')).resolves.toBeUndefined()
  })
})
