import type { IEventEmitter } from '@foxycape/core/kernal'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import { loadAiReplyLanguage } from '@/ai/chat/aiPrefs'
import { useLlmClient, useModelProvider, type LlmModelProviderDeps } from '@/ai/llm'
import { extractErrorPayload } from '@/ai/llm/error'
import { CustomError } from '@/lib/error'
import {
  resolveSummaryFileParser,
  useSegmentSummaryGenerator,
  type SegmentSummaryGeneratorContextDeps,
} from '@/ai/summary/useSegmentSummaryGenerator'
import { isNotLoginResponse } from '@/api/ApiConstants'
import {
  buildAiMetadataDocumentSection,
  classifyAiMetadataFailure,
  flattenNavOutlineTitles,
  resolveAiModelAvailability,
  parseAiMetadataJson,
  throwIfAborted,
  type ExtractAiMetadataProgress,
  type ExtractAiMetadataResult,
} from './aiMetadata'

export type ExtractAiMetadataDeps = SegmentSummaryGeneratorContextDeps

export type {
  ExtractAiMetadataFailReason,
  ExtractAiMetadataProgress,
  ExtractAiMetadataResult,
} from './aiMetadata'

const SYSTEM_PROMPT = [
  'You are a careful document analyst.',
  'Read the provided book text and return bibliographic details and a concise synopsis.',
  'Prefer facts grounded in the text. If a field is unknown, use null.',
].join(' ')

const buildUserPrompt = (documentSection: string, languageTitle: string) => `Analyze the following document and return metadata.

${documentSection}

Return only a valid JSON object. No markdown fences. Use null when a field cannot be determined.
{
  "title": "document title or null",
  "author": "author or null",
  "issueDate": "publication date YYYY-MM-DD or null",
  "publisher": "publisher or null",
  "abstract": "concise synopsis, at most 1000 characters, or null",
  "score": integer 1-10 or null,
  "authorInfo": "author background related to this work, at most 1500 characters, or null",
  "backgroundInfo": "historical or social context, at most 1500 characters, or null",
  "recommendedBooks": [{ "title": "title", "author": "author", "introduction": "why it is related, at most 400 characters" }],
  "additionalInfo": "other useful notes, at most 1000 characters, or null",
  "tags": ["keyword"]
}

recommendedBooks must be an array of objects with title, author, and introduction. Use [] when none.
tags must be a string array.
Reply in **${languageTitle}**. Keep title, author, and publisher in the original language when there is no natural translation.
`

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const readErrorMessage = (error: unknown, payload: unknown) => {
  const record = asRecord(payload)
  const description = record && typeof record.description === 'string' ? record.description.trim() : ''
  if (description) {
    return description
  }
  const payloadMessage = record && typeof record.message === 'string' ? record.message.trim() : ''
  if (payloadMessage) {
    return payloadMessage
  }
  if (typeof payload === 'string' && payload.trim() && !payload.trim().startsWith('{')) {
    return payload.trim()
  }
  if (error instanceof Error && error.message.trim() && !error.message.trim().startsWith('{')) {
    return error.message.trim()
  }
  return ''
}

const isNetworkError = (error: unknown, message: string) => {
  const name = error instanceof Error ? error.name : ''
  return (
    name === 'APIConnectionError' ||
    message === 'Failed to fetch' ||
    /NetworkError|load failed|\bnetwork\b|ERR_NETWORK|ECONNRESET|ENOTFOUND|ETIMEDOUT|ECONNREFUSED/i.test(message)
  )
}

const classifyCaughtError = (error: unknown): ExtractAiMetadataResult => {
  const payload = extractErrorPayload(error)
  const rawMessage = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const message = readErrorMessage(error, payload)
  const payloadCode = asRecord(payload)?.code
  const reason = classifyAiMetadataFailure({
    code: error instanceof CustomError ? error.code : payloadCode != null ? String(payloadCode) : undefined,
    message: rawMessage || message,
    isNotLogin: isNotLoginResponse(error) || isNotLoginResponse(payload),
    isNetwork: isNetworkError(error, rawMessage || message),
  })
  return {
    ok: false,
    reason,
    message: reason === 'failed' ? message || undefined : undefined,
  }
}

const readNavOutline = async (deps: ExtractAiMetadataDeps, simpleId: string) => {
  try {
    const session = await resolveSummaryFileParser(deps, simpleId)
    try {
      const nav = await session.fileParser.getNav()
      return flattenNavOutlineTitles(nav?.navPoints ?? [])
    } finally {
      await session.release?.()
    }
  } catch {
    return []
  }
}

const readBookText = async (
  deps: SegmentSummaryGeneratorContextDeps,
  simpleId: string,
  signal: AbortSignal | undefined,
  onProgress?: (progress: ExtractAiMetadataProgress) => void,
) => {
  const generator = await useSegmentSummaryGenerator(deps)
  throwIfAborted(signal)
  const segments = await generator.getSegments(simpleId, 0.2)
  throwIfAborted(signal)
  const summaries = segments.map((segment) => segment.summary?.trim() ?? '').filter(Boolean)
  if (summaries.length > 0) {
    onProgress?.({ phase: 'reading', percent: 40 })
    return {
      text: summaries.join('\n'),
      fromSummaries: true,
      partCount: summaries.length,
      tocTitles: segments.map((segment) => segment.title?.trim() ?? '').filter(Boolean),
    }
  }
  const tocTitles = await readNavOutline(deps, simpleId)
  throwIfAborted(signal)
  const fulltext = await generator.getSpineFulltext(simpleId, (event) => {
    throwIfAborted(signal)
    const ratio = event.total > 0 ? (event.index + 1) / event.total : 0
    onProgress?.({ phase: 'reading', percent: Math.max(1, Math.round(ratio * 40)) })
  })
  throwIfAborted(signal)
  return { text: fulltext, fromSummaries: false, partCount: 0, tocTitles }
}

export const resolveUsableAiModel = async (
  deps: LlmModelProviderDeps,
  events: Pick<IEventEmitter, 'emit'>,
) => {
  try {
    const modelProvider = useModelProvider(deps, events)
    const customSettings = await modelProvider.getSettings(true)
    const hasCustomModel = customSettings.some((setting) => (setting.models ?? []).some((model) => model.name.trim()))
    const user = await deps.account.getUser()
    return resolveAiModelAvailability({
      hasCustomModel,
      isLoggedIn: !!user?.accessToken,
      tokenCount: user?.availableAITokenCount ?? 0,
    })
  } catch {
    return { ok: false as const, reason: 'no-model' as const }
  }
}

export const hasUsableAiModel = async (
  deps: LlmModelProviderDeps,
  events: Pick<IEventEmitter, 'emit'>,
) => (await resolveUsableAiModel(deps, events)).ok

export const extractAiMetadata = async (
  deps: ExtractAiMetadataDeps,
  options: {
    simpleId: string
    signal?: AbortSignal
    onProgress?: (progress: ExtractAiMetadataProgress) => void
  },
): Promise<ExtractAiMetadataResult> => {
  const { simpleId, signal, onProgress } = options
  if (!simpleId.trim()) {
    return { ok: false, reason: 'empty' }
  }
  try {
    throwIfAborted(signal)
    onProgress?.({ phase: 'reading', percent: 4 })
    const source = await readBookText(deps, simpleId, signal, onProgress)
    if (!source.text.trim()) {
      return { ok: false, reason: 'empty' }
    }
    onProgress?.({ phase: 'enriching', percent: 48 })
    const language = await loadAiReplyLanguage({
      httpClient: deps.httpClient,
      storage: deps.storage,
      locale: deps.locale,
    })
    throwIfAborted(signal)
    const modelProvider = useModelProvider(
      { kv: deps.storage.kv, account: deps.account, locale: deps.locale },
      deps.events,
    )
    const model = await modelProvider.getInuseModel()
    const taskId = getRandomId(true)
    const response = await useLlmClient(
      {
        apiClient: deps.apiClient,
        account: deps.account,
        aiQuota: deps.aiQuota,
        kv: deps.storage.kv,
        locale: deps.locale,
      },
      deps.events,
    ).complete({
      taskId,
      platformId: model.platformId,
      model: model.model,
      purpose: 'extract-metadata',
      quotaNotice: 'none',
      responseLanguage: language.code,
      messages: [
        { role: 'system', content: `${SYSTEM_PROMPT} Reply in **${language.title}**.` },
        {
          role: 'user',
          content: buildUserPrompt(
            buildAiMetadataDocumentSection({
              text: source.text,
              fromSummaries: source.fromSummaries,
              partCount: source.partCount,
              tocTitles: source.tocTitles,
            }),
            language.title,
          ),
        },
      ],
      body: {
        stream: false,
        response_format: { type: 'json_object' },
        // enable_thinking: false,
      },
      signal,
    })
    throwIfAborted(signal)
    if (!response.success || !response.content.trim()) {
      return { ok: false, reason: 'failed' }
    }
    const metadata = parseAiMetadataJson(response.content)
    if (!metadata) {
      return { ok: false, reason: 'failed' }
    }
    onProgress?.({ phase: 'saving', percent: 96 })
    return { ok: true, metadata }
  } catch (error) {
    if (signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
      return { ok: false, reason: 'cancelled' }
    }
    return classifyCaughtError(error)
  }
}
