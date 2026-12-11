import { getByteLength } from '@foxycape/core/kernal/common/text'
import { getHostContext, hasHostContext } from '@/hostContext'
import { patchResourceSettings, readResourceSettings } from '@/storage/resourceSettings'
import { abortError, isSummaryAbortError, throwIfAborted } from './abort'
import type { FileParserSession, Segment } from './types'
import type { ISegmentSummaryGenerator } from './ISegmentSummaryGenerator'
import {
  useSegmentSummaryGenerator,
  type SegmentSummaryGeneratorContextDeps,
} from './useSegmentSummaryGenerator'

export const SEGMENT_SUMMARY_TOLERANCE_RATIO = 0.2
export const AUTO_SEGMENT_SUMMARY_MAX_BYTES = 2_000_000

const noAskLongTextSimpleIds = new Set<string>()
const declinedCharCounts = new Map<string, number>()
const declineHintedIds = new Set<string>()
const ensureInflight = new Map<string, Promise<EnsureBookSegmentSummariesResult>>()

export const resetNoAskLongTextSimpleIds = () => {
  noAskLongTextSimpleIds.clear()
  declinedCharCounts.clear()
  declineHintedIds.clear()
  ensureInflight.clear()
}

const bookIdOf = (simpleId: string) => simpleId.trim()

const settingsIdsFor = (simpleId: string) => ({
  simpleId: bookIdOf(simpleId) || simpleId,
})

const rememberDeclineInMemory = (id: string, charCount: number) => {
  noAskLongTextSimpleIds.add(id)
  declinedCharCounts.set(id, charCount)
}

export const isLongTextAnalysisDeclined = async (simpleId: string) => {
  const id = bookIdOf(simpleId)
  if (!id) {
    return false
  }
  if (noAskLongTextSimpleIds.has(id)) {
    return true
  }
  if (!hasHostContext()) {
    return false
  }
  const stored = await readResourceSettings(getHostContext().storage.kv, settingsIdsFor(simpleId))
  const charCount = stored?.longTextAnalysis?.charCount
  if (typeof charCount !== 'number') {
    return false
  }
  rememberDeclineInMemory(id, charCount)
  return true
}

export const allowLongTextAnalysis = async (simpleId: string) => {
  const id = bookIdOf(simpleId)
  if (id) {
    noAskLongTextSimpleIds.delete(id)
    declinedCharCounts.delete(id)
  }
  if (!hasHostContext()) {
    return
  }
  await patchResourceSettings(
    getHostContext().storage.kv,
    settingsIdsFor(simpleId),
    'longTextAnalysis',
    undefined,
  )
}

export const longTextDeclinedCharCount = async (simpleId: string) => {
  const id = bookIdOf(simpleId)
  const count = id ? declinedCharCounts.get(id) : undefined
  if (count != null) {
    return count
  }
  if (!hasHostContext()) {
    return 0
  }
  const stored = await readResourceSettings(getHostContext().storage.kv, settingsIdsFor(simpleId))
  return stored?.longTextAnalysis?.charCount ?? 0
}

export const takeLongTextDeclineHint = async (simpleId: string) => {
  const id = bookIdOf(simpleId)
  if (!id || declineHintedIds.has(id)) {
    return false
  }
  declineHintedIds.add(id)
  return true
}

const rememberLongTextDecline = async (simpleId: string, charCount: number) => {
  const id = bookIdOf(simpleId)
  if (id) {
    rememberDeclineInMemory(id, charCount)
  }
  if (!hasHostContext()) {
    return
  }
  await patchResourceSettings(
    getHostContext().storage.kv,
    settingsIdsFor(simpleId),
    'longTextAnalysis',
    { charCount },
  )
}

export type EnsureBookExtractProgress = {
  total: number
  index: number
  url: string
  text: string
}

export type EnsureBookSegmentSummariesOptions = {
  simpleId: string
  generator?: ISegmentSummaryGenerator
  summaryDeps?: SegmentSummaryGeneratorContextDeps
  segmentToleranceRatio?: number
  onExtractProgress?: (progress: EnsureBookExtractProgress) => void
  onSummarizeProgress?: (progress: number) => void
  onAwaitingLongTextConsent?: () => void
  askLongTextConsent?: (charCount: number) => Promise<boolean>
  notifyNoFulltext?: boolean
  /** When set, extract and summary share this parser and the caller does not open a second one. */
  resolveFileParser?: (simpleId: string) => Promise<FileParserSession>
  signal?: AbortSignal
}

export type EnsureBookSegmentSummariesResult = {
  segments: Segment[]
  didGenerate: boolean
  noFulltext?: boolean
  declined?: boolean
}

export const ensureBookSegmentSummaries = async (
  options: EnsureBookSegmentSummariesOptions,
): Promise<EnsureBookSegmentSummariesResult> => {
  const seed = options.simpleId
  const pending = ensureInflight.get(seed)
  if (pending) {
    return pending
  }
  let task!: Promise<EnsureBookSegmentSummariesResult>
  task = runEnsureBookSegmentSummaries(options).finally(() => {
    if (ensureInflight.get(seed) === task) {
      ensureInflight.delete(seed)
    }
  })
  ensureInflight.set(seed, task)
  return task
}

const runEnsureBookSegmentSummaries = async (
  options: EnsureBookSegmentSummariesOptions,
): Promise<EnsureBookSegmentSummariesResult> => {
  const {
    simpleId,
    segmentToleranceRatio = SEGMENT_SUMMARY_TOLERANCE_RATIO,
    onExtractProgress,
    onSummarizeProgress,
    onAwaitingLongTextConsent,
    askLongTextConsent,
    resolveFileParser,
    signal,
  } = options
  const generator =
    options.generator ??
    (options.summaryDeps ? await useSegmentSummaryGenerator(options.summaryDeps) : undefined)
  if (!generator) {
    throw new Error('segment summary generator is required')
  }
  throwIfAborted(signal)
  const existing = await generator.getSegments(simpleId, segmentToleranceRatio)
  if (existing.length > 0) {
    return { segments: existing, didGenerate: false }
  }

  const stored = await generator.listStoredSegments(simpleId)
  const session = resolveFileParser ? await resolveFileParser(simpleId) : undefined
  try {
    const runSummarize = async (): Promise<EnsureBookSegmentSummariesResult> => {
      throwIfAborted(signal)
      await generator.generateSummaries(simpleId, {
        progressCallback: onSummarizeProgress,
        session,
        signal,
      })
      const segments = await generator.getSegments(simpleId, segmentToleranceRatio)
      return {
        segments: segments.length > 0 ? segments : stored,
        didGenerate: true,
      }
    }

    const decline = async (charCount: number): Promise<EnsureBookSegmentSummariesResult> => {
      throwIfAborted(signal)
      if (await isLongTextAnalysisDeclined(simpleId)) {
        return { segments: [], didGenerate: false, declined: true }
      }
      onAwaitingLongTextConsent?.()
      const ok = await waitForLongTextConsent(
        askLongTextConsent ? askLongTextConsent(charCount) : Promise.resolve(false),
        signal,
      )
      if (!ok) {
        await rememberLongTextDecline(simpleId, charCount)
        return { segments: [], didGenerate: false, declined: true }
      }
      return runSummarize()
    }

    if (await isLongTextAnalysisDeclined(simpleId)) {
      return { segments: [], didGenerate: false, declined: true }
    }

    throwIfAborted(signal)
    const fulltext = await generator.getSpineFulltext(
      simpleId,
      onExtractProgress,
      session || signal ? { session, signal } : undefined,
    )

    if (!fulltext.trim()) {
      return { segments: [], didGenerate: false, noFulltext: true }
    }

    if (getByteLength(fulltext) <= AUTO_SEGMENT_SUMMARY_MAX_BYTES) {
      return runSummarize()
    }

    return decline(fulltext.length)
  } catch (error) {
    if (isSummaryAbortError(error)) {
      throw error
    }
    throw error instanceof Error ? error : new Error(String(error))
  } finally {
    await session?.release?.()
  }
}

const waitForLongTextConsent = (pending: Promise<boolean>, signal?: AbortSignal) => {
  throwIfAborted(signal)
  if (!signal) {
    return pending
  }
  return new Promise<boolean>((resolve, reject) => {
    const onAbort = () => {
      reject(abortError())
    }
    signal.addEventListener('abort', onAbort, { once: true })
    pending.then(
      (accepted) => {
        signal.removeEventListener('abort', onAbort)
        if (signal.aborted) {
          reject(abortError())
          return
        }
        resolve(accepted)
      },
      (error) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

const BOOK_ENSURE_POOL = 3

export type EnsureBooksResult = {
  usableSimpleIds: string[]
  noFulltextIds: string[]
  declinedIds: string[]
}

export const ensureBooksSegmentSummaries = async (
  simpleIds: string[],
  options: Omit<EnsureBookSegmentSummariesOptions, 'simpleId'>,
): Promise<EnsureBooksResult> => {
  const unique = [...new Set(simpleIds.filter(Boolean))]
  const usableSimpleIds: string[] = []
  const noFulltextIds: string[] = []
  const declinedIds: string[] = []
  let cursor = 0
  const workers = Array.from({ length: Math.min(BOOK_ENSURE_POOL, unique.length || 1) }, async () => {
    while (true) {
      const index = cursor
      cursor += 1
      if (index >= unique.length) {
        return
      }
      const simpleId = unique[index]
      const result = await ensureBookSegmentSummaries({ ...options, simpleId })
      if (result.segments.length > 0) {
        usableSimpleIds.push(simpleId)
      } else if (result.noFulltext) {
        noFulltextIds.push(simpleId)
      } else if (result.declined) {
        declinedIds.push(simpleId)
      }
    }
  })
  if (unique.length > 0) {
    await Promise.all(workers)
  }
  return { usableSimpleIds, noFulltextIds, declinedIds }
}
