import { describe, expect, it, vi } from 'vitest'
import { createChatService } from '@/ai/chat/createChatService'
import { parseCitedIds } from '@/ai/chat/citations'
import { detectModelCapability, type ILlmClient } from '@/ai/llm/ILlmClient'
import type { ILlmModelProvider } from '@/ai/llm/model/ILlmModelProvider'
import type {
  ILlmChatStorage,
  StoredLlmChat,
  StoredLlmLastChat,
  StoredLlmMessage,
} from '@/storage/ILlmChatStorage'
import type { DataSearchOptions } from '@/storage/IStorage'
import { isRelatedQuestionsRequest } from '@/ai/chat/relatedQuestions'
import { mergeById, ownerIdsForQuery } from '@/storage/ownerQuery'

class MemoryLlmChatStorage implements ILlmChatStorage {
  chats = new Map<string, StoredLlmChat>()
  messages = new Map<string, StoredLlmMessage>()
  last = new Map<string, string>()

  private chatKey = (ownerId: string, chatId: string) => `${ownerId}\0${chatId}`
  private messageKey = (ownerId: string, messageId: string) => `${ownerId}\0${messageId}`
  private lastKey = (ownerId: string, simpleId: string) => `${ownerId}\0${simpleId}`

  getChat = async (ownerId: string, chatId: string) => {
    for (const owner of ownerIdsForQuery(ownerId)) {
      const found = this.chats.get(this.chatKey(owner, chatId))
      if (found) {
        return found
      }
    }
    return undefined
  }
  putChat = async (ownerId: string, chat: StoredLlmChat) => {
    this.chats.set(this.chatKey(ownerId, chat.id), { ...chat, ownerId })
  }
  deleteChat = async (ownerId: string, chatId: string) => {
    this.chats.delete(this.chatKey(ownerId, chatId))
    const ids = [...this.messages.values()]
      .filter((item) => item.chatId === chatId)
      .map((item) => item.id)
    await this.deleteMessages(ownerId, ids)
    for (const [key, value] of [...this.last.entries()]) {
      if (key.startsWith(`${ownerId}\0`) && value === chatId) {
        this.last.delete(key)
      }
    }
  }
  listByOwner = async (ownerId: string) =>
    mergeById(
      ownerIdsForQuery(ownerId).map((owner) =>
        [...this.chats.entries()]
          .filter(([key]) => key.startsWith(`${owner}\0`))
          .map(([, chat]) => chat),
      ),
      (chat) => chat.id,
    )
  listByResource = async (ownerId: string, simpleId: string) =>
    mergeById(
      ownerIdsForQuery(ownerId).map((owner) =>
        [...this.chats.entries()]
          .filter(([key, chat]) => key.startsWith(`${owner}\0`) && chat.scope?.simpleIds?.includes(simpleId))
          .map(([, chat]) => chat),
      ),
      (chat) => chat.id,
    )
  search = async (options: DataSearchOptions) => {
    const chats = mergeById(
      ownerIdsForQuery(options.ownerId).map((owner) =>
        [...this.chats.entries()]
          .filter(([key]) => key.startsWith(`${owner}\0`))
          .map(([, chat]) => chat),
      ),
      (chat) => chat.id,
    )
    return { chats, total: chats.length }
  }
  getMessage = async (ownerId: string, messageId: string) => {
    for (const owner of ownerIdsForQuery(ownerId)) {
      const found = this.messages.get(this.messageKey(owner, messageId))
      if (found) {
        return found
      }
    }
    return undefined
  }
  putMessage = async (ownerId: string, message: StoredLlmMessage) => {
    this.messages.set(this.messageKey(ownerId, message.id), { ...message, ownerId })
  }
  deleteMessages = async (ownerId: string, messageIds: string[]) => {
    for (const id of messageIds) {
      this.messages.delete(this.messageKey(ownerId, id))
    }
  }
  listMessages = async (ownerId: string, chatId: string) =>
    mergeById(
      ownerIdsForQuery(ownerId).map((owner) =>
        [...this.messages.entries()]
          .filter(([key, item]) => key.startsWith(`${owner}\0`) && item.chatId === chatId)
          .map(([, item]) => item),
      ),
      (item) => item.id,
    )
  listMessagesByOwner = async (ownerId: string) =>
    mergeById(
      ownerIdsForQuery(ownerId).map((owner) =>
        [...this.messages.entries()]
          .filter(([key]) => key.startsWith(`${owner}\0`))
          .map(([, item]) => item),
      ),
      (item) => item.id,
    )
  countAssistantReplies = async (ownerId: string, chatIds: string[]) => {
    const counts: Record<string, number> = {}
    const wanted = new Set(chatIds)
    for (const message of await this.listMessagesByOwner(ownerId)) {
      if (message.role !== 'assistant' || !wanted.has(message.chatId)) {
        continue
      }
      counts[message.chatId] = (counts[message.chatId] ?? 0) + 1
    }
    return counts
  }
  getLastChatId = async (ownerId: string, simpleId: string) => {
    for (const owner of ownerIdsForQuery(ownerId)) {
      const found = this.last.get(this.lastKey(owner, simpleId))
      if (found) {
        return found
      }
    }
    return undefined
  }
  putLastChat = async (ownerId: string, chat: StoredLlmLastChat) => {
    this.last.set(this.lastKey(ownerId, chat.simpleId), chat.chatId)
  }
  saveLastChatId = async (ownerId: string, simpleId: string, chatId: string) => {
    this.last.set(this.lastKey(ownerId, simpleId), chatId)
  }
  listLastChats = async (ownerId: string): Promise<StoredLlmLastChat[]> =>
    [...this.last.entries()]
      .filter(([key]) => ownerIdsForQuery(ownerId).some((owner) => key.startsWith(`${owner}\0`)))
      .map(([key, chatId]) => {
        const sep = key.indexOf('\0')
        return {
          ownerId: key.slice(0, sep),
          simpleId: key.slice(sep + 1),
          chatId,
        }
      })
  deleteLastChat = async (ownerId: string, simpleId: string) => {
    this.last.delete(this.lastKey(ownerId, simpleId))
  }
}

describe('createChatService', () => {
  it('sends a quote as focus, not as Excerpts, and keeps assistant citations empty without tools', async () => {
    const storage = new MemoryLlmChatStorage()
    const complete = vi.fn(async (request, callbacks) => {
      await callbacks?.onChunk?.({ chunk: {}, content: 'Answer' })
      return {
        success: true,
        content: 'Answer',
      }
    })
    const client: ILlmClient = {
      resolveModel: async () => ({
        platformId: 'p1',
        model: 'm1',
        capability: 'text',
      }),
      complete,
      cancel: async () => {},
      cancelAll: async () => {},
    }
    const service = createChatService({
      llm: { client, modelProvider: {} as ILlmModelProvider },
      storage,
      getOwnerId: async () => 'user-a',
    })

    const chat = await service.createChat({
      scope: { simpleIds: ['doc-1'] },
      title: 'quoted',
    })
    const assistant = await service.send({
      chatId: chat.id,
      text: 'Explain this',
      quote: {
        id: '1',
        simpleId: 'doc-1',
        resourceTitle: 'Guide',
        snippet: 'quoted',
      },
      responseLanguage: 'zh-Hans',
    })

    expect(assistant.content).toBe('Answer')
    expect(assistant.citations).toEqual([])
    expect(storage.messages.size).toBe(2)
    const user = [...storage.messages.values()].find((item) => item.role === 'user')
    expect(user?.citations?.map((item) => item.id)).toEqual(['1'])
    expect(user?.input).toBe('Explain this')
    const userApi = complete.mock.calls[0][0].messages.find((item: { role: string }) => item.role === 'user')
    expect(userApi?.content).toContain('Explain this')
    expect(userApi?.content).toContain('Passage the reader does not understand (explain this, using the book as context)')
    expect(userApi?.content).toContain('quoted')
    expect(userApi?.content).not.toContain('Excerpts:')
    expect(complete).toHaveBeenCalledWith(
      expect.objectContaining({
        responseLanguage: 'zh-Hans',
        messages: expect.arrayContaining([
          expect.objectContaining({
            role: 'system',
            content: expect.stringContaining('use `zh-Hans`'),
          }),
        ]),
      }),
      expect.any(Object),
    )
    expect(complete.mock.calls[0][0].body?.tools).toBeUndefined()
  })

  it('sends hidden image context to the model without storing or showing it', async () => {
    const storage = new MemoryLlmChatStorage()
    const complete = vi.fn(async () => ({
      success: true,
      content: 'Answer',
    }))
    const client: ILlmClient = {
      resolveModel: async () => ({
        platformId: 'p1',
        model: 'm1',
        capability: 'vision' as const,
      }),
      complete,
      cancel: async () => {},
      cancelAll: async () => {},
    }
    const service = createChatService({
      llm: { client, modelProvider: {} as ILlmModelProvider },
      storage,
      getOwnerId: async () => 'user-a',
    })
    const chat = await service.createChat({
      scope: { simpleIds: ['doc-1'] },
      title: 'image',
    })
    await service.send({
      chatId: chat.id,
      text: 'What is this?',
      images: ['data:image/png;base64,aaa'],
      imageContext: 'The river widened.',
      quote: {
        id: '1',
        simpleId: 'doc-1',
        resourceTitle: 'Guide',
        snippet: 'quoted',
      },
    })

    const user = [...storage.messages.values()].find((item) => item.role === 'user')
    expect(user?.citations?.map((item) => item.snippet)).toEqual(['quoted'])
    expect(JSON.stringify(user?.input)).not.toContain('The river widened.')
    expect(JSON.stringify(user?.input)).toContain('data:image/png;base64,aaa')
    const userApi = complete.mock.calls[0][0].messages.find((item: { role: string }) => item.role === 'user')
    const apiText =
      typeof userApi?.content === 'string'
        ? userApi.content
        : userApi?.content?.find((part: { type: string }) => part.type === 'text')?.text
    expect(apiText).toContain('What is this?')
    expect(apiText).toContain('Passage the reader does not understand (explain this, using the book as context)')
    expect(apiText).toContain('quoted')
    expect(apiText).toContain(
      'Surrounding text of the attached image (context, not the answer source):\nThe river widened.',
    )
    const system = complete.mock.calls[0][0].messages.find(
      (item: { role: string }) => item.role === 'system',
    )
    expect(system?.content).toContain('Book image context')
    expect(system?.content).toContain('where in the book the image belongs')
  })

  it('persists only fragment locations the assistant actually cited', async () => {
    const storage = new MemoryLlmChatStorage()
    const complete = vi.fn(async () => ({ success: true, content: 'See [1] and skip 2.' }))
    const mapping = [
      {
        id: '1',
        simpleId: 'doc-1',
        resourceTitle: 'Guide',
        fileIndex: 0,
        startTextOffset: 0,
        endTextOffset: 5,
        snippet: 'Hello',
      },
      {
        id: '2',
        simpleId: 'doc-2',
        resourceTitle: 'Other',
        fileIndex: 1,
        startTextOffset: 10,
        endTextOffset: 20,
        snippet: 'World',
      },
    ]
    const prepareBookTools = vi.fn(async () => ({
      resources: [
        { simpleId: 'doc-1', title: 'Guide' },
        { simpleId: 'doc-2', title: 'Other' },
      ],
      tools: [{ type: 'function' as const, function: { name: 'get_related_segment_summaries', parameters: { type: 'object', properties: {} } } }],
      executeToolCall: async () => 'Hello[1]',
      getCitations: () => mapping,
    }))
    const client: ILlmClient = {
      resolveModel: async () => ({
        platformId: 'p1',
        model: 'm1',
        capability: 'text',
      }),
      complete,
      cancel: async () => {},
      cancelAll: async () => {},
    }
    const service = createChatService({
      llm: { client, modelProvider: {} as ILlmModelProvider },
      storage,
      getOwnerId: async () => 'user-a',
      prepareBookTools,
    })
    const chat = await service.createChat({ scope: { simpleIds: ['doc-1', 'doc-2'] } })
    const assistant = await service.send({ chatId: chat.id, text: 'What is this?' })
    expect(assistant.citations).toEqual([mapping[0]])
    expect(parseCitedIds(assistant.content)).toEqual(['1'])
    const stored = [...storage.messages.values()].find((item) => item.role === 'assistant')
    expect(stored?.citations?.map((item) => item.id)).toEqual(['1'])
    expect(complete.mock.calls[0][0].body?.tools).toHaveLength(1)
    expect(prepareBookTools).toHaveBeenCalledWith(
      expect.objectContaining({
        resources: [
          expect.objectContaining({ simpleId: 'doc-1' }),
          expect.objectContaining({ simpleId: 'doc-2' }),
        ],
      }),
    )
  })

  it('falls back to chat.scope.simpleIds when send omits simpleIds', async () => {
    const storage = new MemoryLlmChatStorage()
    const prepareBookTools = vi.fn(async ({ resources }) => ({
      resources,
      getCitations: () => [],
    }))
    const client: ILlmClient = {
      resolveModel: async () => ({
        platformId: 'p1',
        model: 'm1',
        capability: 'text',
      }),
      complete: async () => ({ success: true, content: 'ok' }),
      cancel: async () => {},
      cancelAll: async () => {},
    }
    const service = createChatService({
      llm: { client, modelProvider: {} as ILlmModelProvider },
      storage,
      getOwnerId: async () => 'user-a',
      prepareBookTools,
    })
    const chat = await service.createChat({ scope: { simpleIds: ['scoped-book'] } })
    await service.send({ chatId: chat.id, text: 'hi' })
    expect(prepareBookTools).toHaveBeenCalledWith(
      expect.objectContaining({
        resources: [expect.objectContaining({ simpleId: 'scoped-book' })],
      }),
    )
  })

  it('sends image_url parts with the user message', async () => {
    const storage = new MemoryLlmChatStorage()
    const complete = vi.fn(async () => ({ success: true, content: 'seen' }))
    const resolveModel = vi.fn(async () => ({
      platformId: 'p1',
      model: 'm1',
      capability: 'vision' as const,
    }))
    const client: ILlmClient = {
      resolveModel,
      complete,
      cancel: async () => {},
      cancelAll: async () => {},
    }
    const service = createChatService({
      llm: { client, modelProvider: {} as ILlmModelProvider },
      storage,
      getOwnerId: async () => 'user-a',
    })
    const chat = await service.createChat({ scope: { simpleIds: ['doc-1'] } })
    await service.send({
      chatId: chat.id,
      text: 'describe',
      images: ['data:image/png;base64,abc'],
    })
    const user = [...storage.messages.values()].find((item) => item.role === 'user')
    expect(user?.input).toEqual([
      { type: 'text', text: 'describe' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,abc' } },
    ])
    expect(resolveModel).toHaveBeenCalledWith(
      [
        { type: 'text', text: 'describe' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,abc' } },
      ],
      expect.any(Array),
    )
    expect(complete).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: 'vision',
        messages: expect.arrayContaining([
          expect.objectContaining({
            role: 'user',
            content: [
              { type: 'text', text: 'describe' },
              { type: 'image_url', image_url: { url: 'data:image/png;base64,abc' } },
            ],
          }),
        ]),
      }),
      expect.any(Object),
    )
  })

  it('keeps later-turn history text but does not resend earlier images', async () => {
    const storage = new MemoryLlmChatStorage()
    const complete = vi.fn(async () => ({ success: true, content: 'ok' }))
    const resolveModel = vi.fn(async (input, messages) => ({
      platformId: 'p1',
      model: 'm1',
      capability: detectModelCapability(input, messages),
    }))
    const client: ILlmClient = {
      resolveModel,
      complete,
      cancel: async () => {},
      cancelAll: async () => {},
    }
    const service = createChatService({
      llm: { client, modelProvider: {} as ILlmModelProvider },
      storage,
      getOwnerId: async () => 'user-a',
    })
    const chat = await service.createChat({ scope: { simpleIds: ['doc-1'] } })
    await service.send({
      chatId: chat.id,
      text: 'describe',
      images: ['data:image/png;base64,abc'],
    })
    await service.send({
      chatId: chat.id,
      text: 'and then?',
    })
    const second = complete.mock.calls
      .map((item) => item[0])
      .find((request) =>
        request.messages.some((item: { role: string; content: unknown }) => item.role === 'user' && item.content === 'and then?'),
      )
    expect(second.purpose).toBe('chat')
    expect(
      second.messages
        .filter((item: { role: string }) => item.role === 'user')
        .map((item: { content: unknown }) => item.content),
    ).toEqual(['describe', 'and then?'])
  })

  it('does not attach tools or book-first rules when every book is declined', async () => {
    const storage = new MemoryLlmChatStorage()
    const complete = vi.fn(async () => ({ success: true, content: 'ok' }))
    const client: ILlmClient = {
      resolveModel: async () => ({
        platformId: 'p1',
        model: 'm1',
        capability: 'text',
      }),
      complete,
      cancel: async () => {},
      cancelAll: async () => {},
    }
    const service = createChatService({
      llm: { client, modelProvider: {} as ILlmModelProvider },
      storage,
      getOwnerId: async () => 'user-a',
      prepareBookTools: async () => ({ resources: [], getCitations: () => [] }),
    })
    const chat = await service.createChat({ scope: { simpleIds: ['doc-1'] } })
    await service.send({ chatId: chat.id, text: 'hi', simpleIds: ['doc-1'] })
    const system = complete.mock.calls[0][0].messages.find((item: { role: string }) => item.role === 'system')
    expect(system?.content).not.toContain('MUST first call tools')
    expect(complete.mock.calls[0][0].body?.tools).toBeUndefined()
  })

  it('cancels the active task', async () => {
    const cancel = vi.fn(async () => {})
    const storage = new MemoryLlmChatStorage()
    const client: ILlmClient = {
      resolveModel: async () => ({
        platformId: 'p1',
        model: 'm1',
        capability: 'text',
      }),
      complete: async () => ({ success: true, content: 'ok' }),
      cancel,
      cancelAll: async () => {},
    }
    const service = createChatService({
      llm: { client, modelProvider: {} as ILlmModelProvider },
      storage,
      getOwnerId: async () => '',
    })
    await service.cancel()
    expect(cancel).not.toHaveBeenCalled()
    await service.cancel('task-1')
    expect(cancel).toHaveBeenCalledWith('task-1')
    await service.cancelChat('missing-chat')
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it('regenerates the assistant reply without adding another user message', async () => {
    const storage = new MemoryLlmChatStorage()
    let reply = 'first'
    const complete = vi.fn(async (request) => {
      if (isRelatedQuestionsRequest(request)) {
        return { success: true, content: '{"questions":[]}' }
      }
      return { success: true, content: reply }
    })
    const client: ILlmClient = {
      resolveModel: async () => ({
        platformId: 'p1',
        model: 'm1',
        capability: 'text',
      }),
      complete,
      cancel: async () => {},
      cancelAll: async () => {},
    }
    const service = createChatService({
      llm: { client, modelProvider: {} as ILlmModelProvider },
      storage,
      getOwnerId: async () => 'user-a',
    })
    const chat = await service.createChat({ scope: { simpleIds: ['doc-1'] } })
    const first = await service.send({ chatId: chat.id, text: 'Explain this' })
    reply = 'second'
    const next = await service.regenerate({ chatId: chat.id, messageId: first.id })
    expect(next.id).toBe(first.id)
    expect(next.content).toBe('second')
    expect([...storage.messages.values()].filter((item) => item.role === 'user')).toHaveLength(1)
  })

  it('reads an anonymous chat after login so regenerate can continue', async () => {
    let ownerId = ''
    const storage = new MemoryLlmChatStorage()
    const complete = vi.fn(async () => ({ success: true, content: 'need login' }))
    const client: ILlmClient = {
      resolveModel: async () => ({
        platformId: 'p1',
        model: 'm1',
        capability: 'text',
      }),
      complete,
      cancel: async () => {},
      cancelAll: async () => {},
    }
    const service = createChatService({
      llm: { client, modelProvider: {} as ILlmModelProvider },
      storage,
      getOwnerId: async () => ownerId,
    })
    const chat = await service.createChat({ scope: { simpleIds: ['doc-1'] } })
    const first = await service.send({ chatId: chat.id, text: 'Explain this' })
    await service.saveLastChatId('doc-1', chat.id)
    expect(await storage.getChat('', chat.id)).toBeTruthy()

    ownerId = 'user-1'
    complete.mockImplementation(async (request) => {
      if (isRelatedQuestionsRequest(request)) {
        return { success: true, content: '{"questions":[]}' }
      }
      return { success: true, content: 'after login' }
    })
    const next = await service.regenerate({ chatId: chat.id, messageId: first.id })
    expect(next.id).toBe(first.id)
    expect(next.content).toBe('after login')
    expect(await storage.listMessages('user-1', chat.id)).toHaveLength(2)
    expect(await service.getLastChatId('doc-1')).toBe(chat.id)
  })

  it('reloads user then assistant even if storage returns them reversed', async () => {
    const storage = new MemoryLlmChatStorage()
    const client: ILlmClient = {
      resolveModel: async () => ({
        platformId: 'p1',
        model: 'm1',
        capability: 'text',
      }),
      complete: async () => ({ success: true, content: 'answer' }),
      cancel: async () => {},
      cancelAll: async () => {},
    }
    const service = createChatService({
      llm: { client, modelProvider: {} as ILlmModelProvider },
      storage,
      getOwnerId: async () => 'user-a',
    })
    const chat = await service.createChat({ scope: { simpleIds: ['doc-1'] } })
    await service.send({ chatId: chat.id, text: 'Explain this' })
    const originalList = storage.listMessages
    storage.listMessages = async (ownerId, chatId) => [...(await originalList(ownerId, chatId))].reverse()
    const loaded = await service.loadMessages(chat.id)
    expect(loaded.map((item) => item.role)).toEqual(['user', 'assistant'])
  })

  it('writes related questions after a successful reply', async () => {
    const storage = new MemoryLlmChatStorage()
    const complete = vi.fn(async (request) => {
      if (isRelatedQuestionsRequest(request)) {
        return { success: true, content: '{"questions":["What next?","Why?"]}' }
      }
      return { success: true, content: 'Answer' }
    })
    const service = createChatService({
      llm: {
        client: {
          resolveModel: async () => ({ platformId: 'p1', model: 'm1', capability: 'text' }),
          complete,
          cancel: async () => {},
          cancelAll: async () => {},
        },
        modelProvider: {} as ILlmModelProvider,
      },
      storage,
      getOwnerId: async () => 'user-a',
    })
    const chat = await service.createChat({ scope: { simpleIds: ['doc-1'] } })
    const assistant = await service.send({ chatId: chat.id, text: 'Explain this' })
    await vi.waitFor(() => {
      const stored = storage.messages.get(`user-a\0${assistant.id}`)
      expect(stored?.relatedQuestions).toEqual(['What next?', 'Why?'])
    })
  })

  it('clears related questions on regenerate', async () => {
    const storage = new MemoryLlmChatStorage()
    let questions = ['Old?']
    let reply = 'first'
    const complete = vi.fn(async (request) => {
      if (isRelatedQuestionsRequest(request)) {
        return { success: true, content: JSON.stringify({ questions }) }
      }
      return { success: true, content: reply }
    })
    const service = createChatService({
      llm: {
        client: {
          resolveModel: async () => ({ platformId: 'p1', model: 'm1', capability: 'text' }),
          complete,
          cancel: async () => {},
          cancelAll: async () => {},
        },
        modelProvider: {} as ILlmModelProvider,
      },
      storage,
      getOwnerId: async () => 'user-a',
    })
    const chat = await service.createChat({ scope: { simpleIds: ['doc-1'] } })
    const assistant = await service.send({ chatId: chat.id, text: 'Explain this' })
    await vi.waitFor(() => {
      expect(storage.messages.get(`user-a\0${assistant.id}`)?.relatedQuestions).toEqual(['Old?'])
    })
    questions = ['New?']
    reply = 'second'
    const next = await service.regenerate({ chatId: chat.id, messageId: assistant.id })
    expect(next.content).toBe('second')
    await vi.waitFor(() => {
      expect(storage.messages.get(`user-a\0${assistant.id}`)?.relatedQuestions).toEqual(['New?'])
    })
  })

  it('discards stale related questions after a newer reply', async () => {
    const storage = new MemoryLlmChatStorage()
    const pending: Array<(value: { success: boolean; content: string }) => void> = []
    const complete = vi.fn(async (request) => {
      if (isRelatedQuestionsRequest(request)) {
        return new Promise<{ success: boolean; content: string }>((resolve) => {
          pending.push(resolve)
        })
      }
      return { success: true, content: 'Answer' }
    })
    const service = createChatService({
      llm: {
        client: {
          resolveModel: async () => ({ platformId: 'p1', model: 'm1', capability: 'text' }),
          complete,
          cancel: async () => {},
          cancelAll: async () => {},
        },
        modelProvider: {} as ILlmModelProvider,
      },
      storage,
      getOwnerId: async () => 'user-a',
    })
    const chat = await service.createChat({ scope: { simpleIds: ['doc-1'] } })
    const first = await service.send({ chatId: chat.id, text: 'First' })
    await vi.waitFor(() => expect(pending.length).toBeGreaterThan(0))
    const second = await service.send({ chatId: chat.id, text: 'Second' })
    await vi.waitFor(() => expect(pending.length).toBeGreaterThan(1))
    pending[0]?.({ success: true, content: '{"questions":["Stale?"]}' })
    await Promise.resolve()
    expect(storage.messages.get(`user-a\0${first.id}`)?.relatedQuestions).toBeUndefined()
    pending[1]?.({ success: true, content: '{"questions":["Fresh?"]}' })
    await vi.waitFor(() => {
      expect(storage.messages.get(`user-a\0${second.id}`)?.relatedQuestions).toEqual(['Fresh?'])
    })
  })

  it('does not send two user turns back-to-back', async () => {
    const storage = new MemoryLlmChatStorage()
    const complete = vi.fn(async (request) => {
      if (isRelatedQuestionsRequest(request)) {
        return { success: true, content: '{"questions":[]}' }
      }
      return { success: true, content: 'ok' }
    })
    const service = createChatService({
      llm: {
        client: {
          resolveModel: async () => ({ platformId: 'p1', model: 'm1', capability: 'text' }),
          complete,
          cancel: async () => {},
          cancelAll: async () => {},
        },
        modelProvider: {} as ILlmModelProvider,
      },
      storage,
      getOwnerId: async () => 'user-a',
    })
    const chat = await service.createChat({ scope: { simpleIds: ['doc-1'] } })
    await service.send({ chatId: chat.id, text: 'First' })
    await service.send({ chatId: chat.id, text: 'Second' })
    const secondReply = complete.mock.calls.find(
      (call) =>
        !isRelatedQuestionsRequest(call[0]) &&
        call[0].messages.some((item: { content?: unknown }) => item.content === 'Second'),
    )
    const roles = secondReply?.[0].messages.map((item: { role: string }) => item.role) ?? []
    expect(roles.filter((role: string) => role === 'user').length).toBeGreaterThan(0)
    for (let index = 1; index < roles.length; index += 1) {
      expect([roles[index - 1], roles[index]]).not.toEqual(['user', 'user'])
    }
    expect(secondReply?.[0].messages.some((item: { role: string; content?: unknown }) => item.role === 'user' && item.content === 'First')).toBe(true)
    expect(secondReply?.[0].messages.some((item: { role: string; content?: unknown }) => item.role === 'assistant' && item.content === 'ok')).toBe(true)
  })

  it('deletes a message from storage without needing chat.messageIds', async () => {
    const storage = new MemoryLlmChatStorage()
    const service = createChatService({
      llm: {
        client: {
          resolveModel: async () => ({ platformId: 'p1', model: 'm1', capability: 'text' }),
          complete: async () => ({ success: true, content: 'ok' }),
          cancel: async () => {},
          cancelAll: async () => {},
        },
        modelProvider: {} as ILlmModelProvider,
      },
      storage,
      getOwnerId: async () => 'user-a',
    })
    const chat = await service.createChat({ scope: { simpleIds: ['doc-1'] } })
    const assistant = await service.send({ chatId: chat.id, text: 'Explain this' })
    await service.deleteMessage(chat.id, assistant.id)
    expect(await storage.getMessage('user-a', assistant.id)).toBeUndefined()
    expect((await service.loadMessages(chat.id)).some((item) => item.id === assistant.id)).toBe(false)
  })

  it('deletes an unfinished reply with its user message and keeps a done reply', async () => {
    const storage = new MemoryLlmChatStorage()
    const service = createChatService({
      llm: {
        client: {
          resolveModel: async () => ({ platformId: 'p1', model: 'm1', capability: 'text' }),
          complete: async () => ({ success: true, content: 'ok' }),
          cancel: async () => {},
          cancelAll: async () => {},
        },
        modelProvider: {} as ILlmModelProvider,
      },
      storage,
      getOwnerId: async () => 'user-a',
    })
    const chat = await service.createChat({ scope: { simpleIds: ['doc-1'] } })
    const now = Date.now()
    await storage.putMessage('user-a', {
      id: 'user-error',
      chatId: chat.id,
      createdAt: now,
      role: 'user',
      input: 'Failed question',
      content: '',
      state: 'done',
    })
    await storage.putMessage('user-a', {
      id: 'assistant-error',
      chatId: chat.id,
      createdAt: now + 1,
      role: 'assistant',
      input: 'Failed question',
      content: '',
      state: 'error',
      inputMessageId: 'user-error',
    })
    await storage.putMessage('user-a', {
      id: 'user-done',
      chatId: chat.id,
      createdAt: now + 2,
      role: 'user',
      input: 'Done question',
      content: '',
      state: 'done',
    })
    await storage.putMessage('user-a', {
      id: 'assistant-done',
      chatId: chat.id,
      createdAt: now + 3,
      role: 'assistant',
      input: 'Done question',
      content: 'answer',
      state: 'done',
      inputMessageId: 'user-done',
    })

    await service.deleteMessage(chat.id, 'user-error')
    const afterError = await service.loadMessages(chat.id)
    expect(afterError.map((item) => item.id)).toEqual(['user-done', 'assistant-done'])

    await service.deleteMessage(chat.id, 'user-done')
    const afterDone = await service.loadMessages(chat.id)
    expect(afterDone.map((item) => item.id)).toEqual(['assistant-done'])
  })
})
