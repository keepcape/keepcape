import type { IOwner } from '@/identity/IOwner'
import { useLlmClient } from '@/ai/llm'
import {
  resolveSummaryFileParser,
  useSegmentSummaryGenerator,
  type SegmentSummaryGeneratorContextDeps,
} from '@/ai/summary/useSegmentSummaryGenerator'
import { ensureBooksSegmentSummaries } from '@/ai/summary/ensureBookSegmentSummaries'
import { attachBookTools } from '@/ai/tools/attachBookTools'
import { createChatService, type ChatService, type PreparedBookTools } from './createChatService'
import { loadBookProfile } from './loadBookProfile'
import type { ResourceRef } from './types'
import { ReaderHub } from '@foxycape/core/ReaderHub'

let cached: Promise<ChatService> | undefined

export type ChatServiceContextDeps = SegmentSummaryGeneratorContextDeps & {
  owner: IOwner
}

const notify = (message: string) => {
  const notifier =
    ReaderHub.getFocusReader()?.notifier ??
    ReaderHub.getActiveReader()?.notifier ??
    ReaderHub.readers[0]?.notifier
  notifier?.info(message)
}

const prepareBookTools = async (
  deps: SegmentSummaryGeneratorContextDeps,
  input: {
  resources: ResourceRef[]
  askLongTextConsent?: (charCount: number) => Promise<boolean>
  onPreprocess?: (state: {
    phase: 'idle' | 'extract' | 'summarize' | 'ask'
    simpleId?: string
    total?: number
    index?: number
    text?: string
    progress?: number
  }) => void
  onRelatedReasoning?: (reasoning?: string) => void | Promise<void>
  signal?: AbortSignal
}): Promise<PreparedBookTools | undefined> => {
  const resources = input.resources.filter((item) => item.simpleId)
  if (resources.length === 0) {
    return undefined
  }
  const generator = await useSegmentSummaryGenerator(deps)
  let consentPromise: Promise<boolean> | undefined
  const ensured = await ensureBooksSegmentSummaries(
    resources.map((item) => item.simpleId),
    {
      generator,
      notifyNoFulltext: true,
      onExtractProgress: (progress) => {
        input.onPreprocess?.({
          phase: 'extract',
          total: progress.total,
          index: progress.index,
          text: progress.text,
        })
      },
      onSummarizeProgress: (progress) => {
        input.onPreprocess?.({ phase: 'summarize', progress })
      },
      onAwaitingLongTextConsent: () => {
        input.onPreprocess?.({ phase: 'ask' })
      },
      askLongTextConsent: async (charCount) => {
        if (!input.askLongTextConsent) {
          return false
        }
        if (!consentPromise) {
          consentPromise = input.askLongTextConsent(charCount)
        }
        return consentPromise
      },
      summaryDeps: deps,
      resolveFileParser: (simpleId) => resolveSummaryFileParser(deps, simpleId),
      signal: input.signal,
    },
  )
  if (ensured.noFulltextIds.length > 0) {
    notify('No full text.')
  }
  const skippedIds = new Set([...ensured.declinedIds, ...ensured.noFulltextIds])
  const unanalyzedBooks = await Promise.all(
    resources.filter((item) => skippedIds.has(item.simpleId)).map((item) =>
      loadBookProfile(item, { storage: deps.storage, owner: deps.owner }),
    ),
  )
  const usable = resources.filter((item) => ensured.usableSimpleIds.includes(item.simpleId))
  if (usable.length === 0) {
    return { resources: [], unanalyzedBooks, getCitations: () => [] }
  }
  const attached = attachBookTools({
    resources: usable,
    generator,
    onRelatedReasoning: async (reasoning) => {
      await input.onRelatedReasoning?.(reasoning)
    },
  })
  return {
    resources: usable,
    unanalyzedBooks,
    tools: attached.tools,
    executeToolCall: attached.executeToolCall,
    getCitations: attached.getCitations,
  }
}

export const useChatService = (deps: ChatServiceContextDeps): Promise<ChatService> => {
  if (!cached) {
    cached = (async () => {
      return createChatService({
        client: useLlmClient(
          {
            apiClient: deps.apiClient,
            account: deps.account,
            aiQuota: deps.aiQuota,
            kv: deps.storage.kv,
            locale: deps.locale,
          },
          deps.events,
        ),
        storage: deps.storage.llmChat,
        getOwnerId: () => deps.owner.getOwnerId(),
        getUiLanguage: () => deps.locale.getCurrentLanguage() || 'en',
        prepareBookTools: (input) => prepareBookTools(deps, input),
      })
    })()
  }
  return cached
}

export const resetChatService = () => {
  cached = undefined
}
