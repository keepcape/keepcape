import { JSONParser } from '@streamparser/json'
import type { IEventEmitter } from '@foxycape/core/kernal'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { IAccount } from '@/account'
import type { ILlmClient, ILlmModelProvider } from '../llm'
import type { AiReplyLanguage } from '../chat/aiPrefs'
import type { RelatedSegmentGeneratingCallback, Segment } from './types'
import { assertOfficialTokenAvailable } from './generateSummary'

export const RELATED_SEGMENTS_BATCH_TOKEN_BUDGET = 30000
export const RELATED_SEGMENTS_MAX_BATCHES = 5

export type RelatedSegmentsDeps = {
  client: ILlmClient
  modelProvider: ILlmModelProvider
  getUser?: IAccount['getUser']
  getResponseLanguage: () => Promise<AiReplyLanguage>
  events?: Pick<IEventEmitter, 'emit'>
  isLoggedIn: () => boolean
}

const effectiveSummaryTokenCount = (segment: Segment): number => {
  const slice = (segment.summary ?? '').slice(0, 5000)
  if (segment.summaryTokenCount != null && segment.summaryTokenCount > 0) {
    return segment.summaryTokenCount
  }
  return Math.max(1, Math.ceil(slice.length / 3))
}

export const buildRelatedSegmentBatches = (sortedSegments: Segment[]): Segment[][] => {
  const groups: Segment[][] = []
  let current: Segment[] = []
  let sum = 0
  for (const segment of sortedSegments) {
    const tokens = effectiveSummaryTokenCount(segment)
    if (current.length > 0 && sum + tokens > RELATED_SEGMENTS_BATCH_TOKEN_BUDGET) {
      groups.push(current)
      current = []
      sum = 0
      if (groups.length >= RELATED_SEGMENTS_MAX_BATCHES) {
        break
      }
    }
    if (groups.length >= RELATED_SEGMENTS_MAX_BATCHES) {
      break
    }
    current.push(segment)
    sum += tokens
  }
  if (current.length > 0 && groups.length < RELATED_SEGMENTS_MAX_BATCHES) {
    groups.push(current)
  }
  return groups
}

const buildRelatedSegmentsSystemContent = (
  batchSegments: Segment[],
  query: string,
  languageTitle: string,
  batchIndex: number,
  batchTotal: number,
): string => {
  const documents = JSON.stringify(
    batchSegments.map((segment) => ({
      id: `${(segment.sequence ?? 0) + 1}`,
      title: segment.title ?? '',
      summary: (segment.summary ?? '').slice(0, 5000),
    })),
  )
  const batchNote =
    batchTotal > 1
      ? `This is batch ${batchIndex} of ${batchTotal}. Only choose IDs from this batch's Documents list. Other batches are evaluated separately.\n`
      : ''
  return [
    'You are given a list of documents with their IDs, titles, and summaries.',
    batchNote,
    `Documents: ${documents}`,
    'Now, your task is to select documents that may contain information relevant to answering the user query.',
    `Query: ${query}`,
    'Response Format (strict JSON object):',
    '- Put the key "Thinking" first (string): brief rationale for which documents you select, in natural language.',
    '- Then the key "answer": a JSON array of relevant document id strings (same ids as in Documents). At most 5 ids; use [] if none match.',
    'Example: {"Thinking":"<rationale>","answer":["doc_id1","doc_id2"]}',
    'Return only one JSON object, no markdown fences or extra text.',
    `Language: use ${languageTitle} for the "Thinking" string and any natural-language in JSON string values; do not mix languages.`,
  ].join('\n')
}

const unwrapJsonText = (raw: string): string => {
  let text = raw.trim()
  const codeBlock = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (codeBlock) {
    text = codeBlock[1].trim()
  }
  return text
}

export const parseRelatedSegmentIdsFromModelText = (raw: string): string[] | null => {
  if (!raw?.trim()) {
    return null
  }
  try {
    const parsed = JSON.parse(unwrapJsonText(raw)) as unknown
    if (!parsed || typeof parsed !== 'object') {
      return null
    }
    const answer = (parsed as { answer?: unknown }).answer
    if (!Array.isArray(answer)) {
      return null
    }
    return answer.filter((item): item is string => typeof item === 'string' && item.length > 0).slice(0, 5)
  } catch {
    return null
  }
}

export const parseThinkingFromRelatedResponse = (raw: string): string | null => {
  if (!raw?.trim()) {
    return null
  }
  try {
    const parsed = JSON.parse(unwrapJsonText(raw)) as Record<string, unknown>
    const thinking = parsed.Thinking ?? parsed.thinking
    return typeof thinking === 'string' ? thinking : null
  } catch {
    return null
  }
}

export const mergeRelatedSegmentIdsFromBatches = (batchResults: { ids: string[] }[]): string[] => {
  const seen = new Set<string>()
  const merged: string[] = []
  for (const { ids } of batchResults) {
    for (const id of ids) {
      if (!seen.has(id)) {
        seen.add(id)
        merged.push(id)
      }
      if (merged.length >= 5) {
        return merged
      }
    }
  }
  return merged
}

const createThinkingJsonStreamState = () => {
  const state = { thinking: '' }
  let fed = 0
  let parser: JSONParser

  const attachParser = () => {
    parser = new JSONParser({
      paths: ['$.Thinking'],
      emitPartialTokens: true,
      emitPartialValues: true,
    })
    parser.onValue = (info) => {
      if (typeof info.value === 'string') {
        state.thinking = info.value
      }
    }
  }

  const recoverAndFeed = (full: string, done: boolean) => {
    state.thinking = ''
    fed = 0
    attachParser()
    try {
      if (full.length > 0) {
        parser.write(full)
        fed = full.length
      }
      if (done) {
        parser.end()
      }
    } catch {
      fed = 0
    }
  }

  attachParser()

  const feed = (full: string, done: boolean) => {
    try {
      if (full.length > fed) {
        parser.write(full.slice(fed))
        fed = full.length
      }
      if (done) {
        parser.end()
      }
    } catch {
      recoverAndFeed(full, done)
    }
  }

  return { state, feed }
}

const requestRelatedSegmentIdsOneBatch = async (
  deps: RelatedSegmentsDeps,
  batchSegments: Segment[],
  query: string,
  languageTitle: string,
  batchIndex: number,
  batchTotal: number,
  generatingCallback?: RelatedSegmentGeneratingCallback,
): Promise<{ ids: string[]; raw: string; thinking: string | null }> => {
  const inuseModel = await deps.modelProvider.getInuseModel()
  await assertOfficialTokenAvailable(inuseModel.platformId, deps.getUser, deps.events, deps.isLoggedIn)
  const system = buildRelatedSegmentsSystemContent(
    batchSegments,
    query,
    languageTitle,
    batchIndex,
    batchTotal,
  )
  const useStream = generatingCallback != null
  const thinkingStream = useStream ? createThinkingJsonStreamState() : null

  const runOnce = async (maxOut: number) =>
    deps.client.complete(
      {
        taskId: getRandomId(true),
        platformId: inuseModel.platformId,
        model: inuseModel.model,
        purpose: 'extract-metadata',
        quotaNotice: 'none',
        messages: [{ role: 'system', content: system }],
        body: {
          stream: useStream,
          response_format: { type: 'json_object' },
          max_completion_tokens: maxOut,
          enable_thinking: false,
          thinking: { type: 'disabled' },
        },
      },
      generatingCallback
        ? {
            onChunk: async (event) => {
              const full = event.content ?? ''
              thinkingStream!.feed(full, event.done === true)
              await Promise.resolve(
                generatingCallback(thinkingStream!.state.thinking || undefined, full || undefined),
              )
            },
          }
        : undefined,
    )

  let response = await runOnce(2048)
  if (response?.success && response.finishReason === 'length') {
    const retry = await runOnce(4096)
    if (retry) {
      response = retry
    }
  }
  const raw = response?.content ?? ''
  if (!response?.success || raw === '') {
    return { ids: [], raw, thinking: null }
  }
  return {
    ids: parseRelatedSegmentIdsFromModelText(raw) ?? [],
    raw,
    thinking: parseThinkingFromRelatedResponse(raw),
  }
}

export const selectRelatedSegments = async (
  deps: RelatedSegmentsDeps,
  segments: Segment[],
  query: string,
  generatingCallback?: RelatedSegmentGeneratingCallback,
): Promise<Segment[]> => {
  const language = await deps.getResponseLanguage()
  const batches = buildRelatedSegmentBatches(segments)
  if (!batches.length) {
    return []
  }
  const results: { ids: string[] }[] = []
  for (let i = 0; i < batches.length; i++) {
    const batchCallback =
      generatingCallback && batches.length > 1
        ? async (reasoning: string | undefined, content: string | undefined) => {
            const prefix = i > 0 ? `[${i + 1}/${batches.length}]\n` : ''
            const prefixed =
              reasoning != null && reasoning !== ''
                ? prefix + reasoning
                : prefix !== ''
                  ? prefix.trimEnd()
                  : undefined
            await Promise.resolve(generatingCallback(prefixed, content))
          }
        : generatingCallback
    results.push(
      await requestRelatedSegmentIdsOneBatch(
        deps,
        batches[i],
        query,
        language.title,
        i + 1,
        batches.length,
        batchCallback,
      ),
    )
  }
  const ids = mergeRelatedSegmentIdsFromBatches(results)
  if (!ids.length) {
    return []
  }
  return segments.filter(
    (segment) => ids.includes(segment.id) || ids.includes(`${(segment.sequence ?? 0) + 1}`),
  )
}
