import type { IEventEmitter, IFileParser, TextFormatOptions } from '@foxycape/core/kernal'
import { containValues } from '@foxycape/core/kernal/common/array'
import type { ICrypto } from '@foxycape/core/kernal/crypto/ICrypto'
import { APIConnectionError, APIError, APIUserAbortError } from 'openai'
import type { ISegmentSummaryStorage } from '@/storage/ISegmentSummaryStorage'
import type { ITextBuilder, SpineTextFormatOptions } from '@/services/texts/ITextBuilder'
import type { IAccount } from '@/account'
import type { ILlmClient, ILlmModelProvider } from '../llm'
import { CustomError } from '@/lib/error'
import { isSummaryAbortError, throwIfAborted } from './abort'
import { collectNavSummaryJobs, splitContent, type NavSummaryJobMeta } from './collectNavJobs'
import { hashSegmentId } from './hashSegmentId'
import { assertOfficialTokenAvailable, generateSummary } from './generateSummary'
import type { ISegmentSummaryGenerator } from './ISegmentSummaryGenerator'
import { isSegmentSummaryFinished, isSegmentSummaryRetryable, sortSegmentsByLinearOrder } from './segmentUtil'
import type { FileParserSession, GenerateSummariesOptions, RelatedSegmentGeneratingCallback, Segment } from './types'
import { selectRelatedSegments, type RelatedSegmentsDeps } from './relatedSegments'

const SUMMARY_CONCURRENCY = 10
const TEXT_FORMAT_OPTIONS: TextFormatOptions = {
  removeCJWhitespace: true,
  removeConsecutiveBlankLine: true,
  removeConsecutiveWhitespaceCharacters: true,
  convertEOLToCRLF: true,
}

const summariesInflight = new Map<string, Promise<Segment[]>>()
const summariesProgressListeners = new Map<string, Set<(progress: number) => void>>()

export type SegmentSummaryGeneratorDeps = {
  client: ILlmClient
  modelProvider: ILlmModelProvider
  storage: ISegmentSummaryStorage
  account: IAccount
  crypto: ICrypto
  getTextBuilder: (fileParser: IFileParser, options?: { simpleId?: string }) => Promise<ITextBuilder>
  resolveFileParser: (simpleId: string) => Promise<FileParserSession>
  getResponseLanguage?: RelatedSegmentsDeps['getResponseLanguage']
  events?: Pick<IEventEmitter, 'emit'>
  isLoggedIn: () => boolean
}

type SummaryJob = {
  id: string
  text: string
  meta: NavSummaryJobMeta
}

export const resetSegmentSummaryRuntime = () => {
  summariesInflight.clear()
  summariesProgressListeners.clear()
}

export class SegmentSummaryGenerator implements ISegmentSummaryGenerator {
  constructor(private readonly deps: SegmentSummaryGeneratorDeps) {}

  listStoredSegments = async (simpleId: string): Promise<Segment[]> => {
    const target = await this.resolveStorageTarget(simpleId)
    return target.cached
  }

  getSegments = async (simpleId: string, allowMaxErrorPercentage?: number): Promise<Segment[]> => {
    const target = await this.resolveStorageTarget(simpleId)
    const list = target.cached
    if (list.length === 0) {
      return []
    }
    let maxBadRatio = 0
    if (allowMaxErrorPercentage != null && Number.isFinite(allowMaxErrorPercentage)) {
      maxBadRatio = Math.min(1, Math.max(0, allowMaxErrorPercentage))
    }
    const badCount = list.filter((segment) => !isSegmentSummaryFinished(segment) || segment.isError === true).length
    if (badCount / list.length <= maxBadRatio) {
      return sortSegmentsByLinearOrder(list)
    }
    return []
  }

  getRelatedSegments = async (
    simpleId: string,
    query: string,
    generatingCallback?: RelatedSegmentGeneratingCallback,
  ): Promise<Segment[]> => {
    const trimmed = query?.trim()
    if (!trimmed) {
      return []
    }
    const segments = await this.getSegments(simpleId, 0.2)
    if (!segments.length) {
      return []
    }
    const getResponseLanguage = this.deps.getResponseLanguage
    if (!getResponseLanguage) {
      return []
    }
    return selectRelatedSegments(
      {
        client: this.deps.client,
        modelProvider: this.deps.modelProvider,
        getUser: () => this.deps.account.getUser(),
        getResponseLanguage,
        events: this.deps.events,
        isLoggedIn: this.deps.isLoggedIn,
      },
      segments,
      trimmed,
      generatingCallback,
    )
  }

  getPartialSpineText = async (
    simpleId: string,
    startFileIndex: number,
    startOffset: number,
    endFileIndex: number,
    endOffset: number,
    options?: SpineTextFormatOptions,
  ): Promise<string> => {
    const session = await this.deps.resolveFileParser(simpleId)
    try {
      const builder = await this.deps.getTextBuilder(session.fileParser, { simpleId: session.simpleId })
      return builder.getPartialSpineText(startFileIndex, startOffset, endFileIndex, endOffset, options)
    } finally {
      await session.release?.()
    }
  }

  getSpineFulltext = async (
    simpleId: string,
    onExtractProgress?: (progress: { total: number; index: number; url: string; text: string }) => void,
    options?: { session?: FileParserSession; signal?: AbortSignal },
  ): Promise<string> => {
    const owned = !options?.session
    const session = options?.session ?? (await this.deps.resolveFileParser(simpleId))
    try {
      throwIfAborted(options?.signal)
      const builder = await this.deps.getTextBuilder(session.fileParser, { simpleId: session.simpleId })
      const parts: string[] = []
      const spines = await builder.getSpineTexts(undefined, async (total, index, url, text) => {
        throwIfAborted(options?.signal)
        onExtractProgress?.({ total, index, url, text })
      })
      for (const spine of spines) {
        const text = spine.text?.trim()
        if (text) {
          parts.push(text)
        }
      }
      return parts.join('\n')
    } finally {
      if (owned) {
        await session.release?.()
      }
    }
  }

  generateSummaries = async (
    simpleId: string,
    options?: GenerateSummariesOptions,
  ): Promise<Segment[]> => {
    const target = await this.resolveStorageTarget(simpleId)
    const lockId = target.lockId
    let listeners = summariesProgressListeners.get(lockId)
    if (!listeners) {
      listeners = new Set()
      summariesProgressListeners.set(lockId, listeners)
    }
    if (options?.progressCallback) {
      listeners.add(options.progressCallback)
    }
    const notify = (progress: number) => {
      const current = summariesProgressListeners.get(lockId)
      if (!current) {
        return
      }
      for (const listener of current) {
        try {
          listener(progress)
        } catch {
          //
        }
      }
    }

    let pending = summariesInflight.get(lockId)
    if (!pending) {
      pending = this.executeGenerateSummariesWork(target.storedId, notify, options).finally(() => {
        summariesInflight.delete(lockId)
      })
      summariesInflight.set(lockId, pending)
    }
    try {
      const segments = await pending
      notify(1)
      return segments
    } catch (error) {
      notify(1)
      throw error
    } finally {
      summariesProgressListeners.delete(lockId)
    }
  }

  private resolveStorageTarget = async (simpleId: string) => {
    const ownerId = await this.resolveOwnerId()
    const cached = await this.deps.storage.listByResource(ownerId, simpleId)
    return { storedId: simpleId, lockId: simpleId, cached }
  }

  private resolveOwnerId = async (): Promise<string> => (await this.deps.account.getOwnerId()) || ''

  private loadSegments = async (simpleId: string): Promise<Segment[]> => {
    const ownerId = await this.resolveOwnerId()
    return this.deps.storage.listByResource(ownerId, simpleId)
  }

  private persistSegment = async (simpleId: string, segment: Segment): Promise<void> => {
    const ownerId = await this.resolveOwnerId()
    await this.deps.storage.put(ownerId, {
      ...segment,
      simpleId,
      ownerId: ownerId || null,
      isFinished: segment.isFinished === true,
      isError: segment.isError === true,
    })
  }

  private deleteStaleSegments = async (simpleId: string, keepIds: Set<string>, cached: Segment[]): Promise<void> => {
    const ownerId = await this.resolveOwnerId()
    await Promise.all(
      cached
        .filter((segment) => !keepIds.has(segment.id))
        .map((segment) => this.deps.storage.delete(ownerId, simpleId, segment.id)),
    )
  }

  private assignLinearSequence = (segments: Segment[]) => {
    segments.forEach((segment, index) => {
      segment.sequence = index
    })
  }

  private newSegmentIdentity = async (
    simpleId: string,
    prev?: Segment,
  ): Promise<Pick<Segment, 'ownerId' | 'simpleId' | 'createdTime' | 'updatedTime'>> => {
    const now = new Date()
    return {
      ownerId: (await this.deps.account.getOwnerId()) || null,
      simpleId,
      createdTime: prev?.createdTime ?? now,
      updatedTime: now,
    }
  }

  private shouldUseCachedSummariesOnly = (segments: Segment[], forceRetryUnfinished?: boolean): boolean => {
    if (segments.every((segment) => isSegmentSummaryFinished(segment))) {
      return true
    }
    if (forceRetryUnfinished) {
      return false
    }
    return !segments.some(isSegmentSummaryRetryable)
  }

  private needsLlmCallForSegment = (prev: Segment | undefined, forceRetryUnfinished?: boolean): boolean => {
    if (!prev) {
      return true
    }
    if (isSegmentSummaryFinished(prev)) {
      return false
    }
    return forceRetryUnfinished === true || (prev.errorCount ?? 0) <= 3
  }

  /** Fail before any empty segment row is written, so a later retry still hits the byte threshold. */
  private assertTokensBeforeNewSummaries = async () => {
    const inuseModel = await this.deps.modelProvider.getInuseModel()
    await assertOfficialTokenAvailable(inuseModel.platformId, this.deps.account.getUser, this.deps.events, this.deps.isLoggedIn)
  }

  private executeGenerateSummariesWork = async (
    simpleId: string,
    progressCallback: (progress: number) => void,
    options?: GenerateSummariesOptions,
  ): Promise<Segment[]> => {
    const forceRetryUnfinished = options?.forceRetryUnfinished === true
    const signal = options?.signal
    throwIfAborted(signal)
    const cached = await this.loadSegments(simpleId)
    if (containValues(cached) && this.shouldUseCachedSummariesOnly(cached, forceRetryUnfinished)) {
      if (cached.some((segment, index) => segment.sequence !== index)) {
        this.assignLinearSequence(cached)
        await Promise.all(cached.map((segment) => this.persistSegment(simpleId, segment)))
      }
      progressCallback(1)
      return cached
    }

    if (containValues(cached)) {
      return this.retryStoredSegments(simpleId, cached, progressCallback, forceRetryUnfinished, options)
    }

    const owned = !options?.session
    const session = options?.session ?? (await this.deps.resolveFileParser(simpleId))
    try {
      throwIfAborted(signal)
      const fileParser = session.fileParser
      const textBuilder = await this.deps.getTextBuilder(fileParser, { simpleId: session.simpleId })
      const previousById = new Map(cached.map((segment) => [segment.id, segment]))
      const jobs = await this.collectJobs(simpleId, fileParser, textBuilder, signal)
      return this.executeJobs(simpleId, jobs, previousById, progressCallback, forceRetryUnfinished, signal)
    } finally {
      if (owned) {
        await session.release?.()
      }
    }
  }

  private retryStoredSegments = async (
    simpleId: string,
    cached: Segment[],
    progressCallback: (progress: number) => void,
    forceRetryUnfinished?: boolean,
    options?: GenerateSummariesOptions,
  ): Promise<Segment[]> => {
    const canRead = (segment: Segment) =>
      segment.startFileIndex != null &&
      segment.startOffset != null &&
      segment.endFileIndex != null &&
      segment.endOffset != null
    const jobs = cached
      .map((segment, index) => ({ segment, index }))
      .filter(
        ({ segment }) => this.needsLlmCallForSegment(segment, forceRetryUnfinished) && canRead(segment),
      )
    if (jobs.length === 0) {
      progressCallback(1)
      return sortSegmentsByLinearOrder(cached)
    }
    const signal = options?.signal
    throwIfAborted(signal)
    await this.assertTokensBeforeNewSummaries()
    const owned = !options?.session
    const session = options?.session ?? (await this.deps.resolveFileParser(simpleId))
    try {
      throwIfAborted(signal)
      const textBuilder = await this.deps.getTextBuilder(session.fileParser, { simpleId: session.simpleId })
      const results = cached.map((segment) => ({ ...segment }))
      const finishedCount = cached.filter((segment) => isSegmentSummaryFinished(segment)).length
      const total = finishedCount + jobs.length
      const reportProgress = (completedPending: number) => {
        progressCallback(total === 0 ? 1 : Math.min(1, (finishedCount + completedPending) / total))
      }
      reportProgress(0)
      let done = 0
      await mapWithConcurrencyLimit(jobs, SUMMARY_CONCURRENCY, async ({ segment, index }) => {
        throwIfAborted(signal)
        const identity = await this.newSegmentIdentity(simpleId, segment)
        try {
          const text = await textBuilder.getPartialSpineText(
            segment.startFileIndex ?? 0,
            segment.startOffset ?? 0,
            segment.endFileIndex ?? 0,
            segment.endOffset ?? 0,
          )
          if (!text.trim()) {
            throw new Error('empty segment')
          }
          const generated = await generateSummary(
            this.deps.client,
            this.deps.modelProvider,
            text,
            this.deps.account.getUser,
            signal,
            this.deps.events,
            this.deps.isLoggedIn,
          )
          results[index] = {
            ...segment,
            ...identity,
            ...generated,
            isFinished: true,
            isError: false,
            errorCount: 0,
          }
        } catch (error) {
          if (isSummaryAbortError(error)) {
            throw error
          }
          results[index] = {
            ...segment,
            ...identity,
            isFinished: false,
            isError: true,
            errorCount: (segment.errorCount ?? 0) + (shouldIncrementSummaryErrorCount(error) ? 1 : 0),
          }
        }
        done += 1
        reportProgress(done)
        await this.persistSegment(simpleId, results[index]!)
      })
      return sortSegmentsByLinearOrder(results)
    } finally {
      if (owned) {
        await session.release?.()
      }
    }
  }

  private collectJobs = async (
    simpleId: string,
    fileParser: IFileParser,
    textBuilder: ITextBuilder,
    signal?: AbortSignal,
  ): Promise<SummaryJob[]> => {
    throwIfAborted(signal)
    const navPoints = (await fileParser.getNav())?.navPoints ?? []
    if (navPoints.length === 0) {
      const jobs: SummaryJob[] = []
      for (const spineFileText of await textBuilder.getSpineTexts(TEXT_FORMAT_OPTIONS)) {
        throwIfAborted(signal)
        for (const textSegment of splitContent(spineFileText.text ?? '')) {
          const text = textSegment.text ?? ''
          jobs.push({
            id: await hashSegmentId(this.deps.crypto, simpleId, text),
            text,
            meta: {
              textLength: textSegment.length,
              title: '',
              navPointUrl: '',
              startFileIndex: spineFileText.fileIndex,
              startOffset: textSegment.offset,
              endFileIndex: spineFileText.fileIndex,
              endOffset: textSegment.offset + textSegment.length,
            },
          })
        }
      }
      return jobs
    }

    const jobs: SummaryJob[] = []
    for (const section of await textBuilder.getNavPointTexts(TEXT_FORMAT_OPTIONS)) {
      throwIfAborted(signal)
      for (const job of await collectNavSummaryJobs(section, fileParser, textBuilder, TEXT_FORMAT_OPTIONS)) {
        jobs.push({
          id: await hashSegmentId(this.deps.crypto, simpleId, job.text),
          text: job.text,
          meta: job.meta,
        })
      }
    }
    return jobs
  }

  private executeJobs = async (
    simpleId: string,
    jobs: SummaryJob[],
    previousById: Map<string, Segment>,
    progressCallback: (progress: number) => void,
    forceRetryUnfinished?: boolean,
    signal?: AbortSignal,
  ): Promise<Segment[]> => {
    const results: Segment[] = new Array(jobs.length)
    const retryIndices: number[] = []
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i]
      const prev = previousById.get(job.id)
      if (!this.needsLlmCallForSegment(prev, forceRetryUnfinished)) {
        results[i] = { ...prev!, simpleId, updatedTime: new Date() }
      } else {
        results[i] = {
          ...(await this.newSegmentIdentity(simpleId, prev)),
          id: job.id,
          summary: '',
          summaryTokenCount: 0,
          inputTokenCount: 0,
          ...job.meta,
          isFinished: false,
          isError: false,
          errorCount: prev?.errorCount ?? 0,
        }
        retryIndices.push(i)
      }
    }
    if (retryIndices.length > 0) {
      throwIfAborted(signal)
      await this.assertTokensBeforeNewSummaries()
    }
    this.assignLinearSequence(results)
    await this.deleteStaleSegments(simpleId, new Set(results.map((segment) => segment.id)), [...previousById.values()])
    await Promise.all(results.map((segment) => this.persistSegment(simpleId, segment)))
    if (retryIndices.length === 0) {
      progressCallback(1)
      return results
    }
    const finishedCount = results.length - retryIndices.length
    const total = results.length
    let done = 0
    progressCallback(total === 0 ? 1 : finishedCount / total)
    const reportDone = () => {
      done++
      progressCallback(total === 0 ? 1 : Math.min(1, (finishedCount + done) / total))
    }
    await mapWithConcurrencyLimit(retryIndices, SUMMARY_CONCURRENCY, async (index) => {
      throwIfAborted(signal)
      const job = jobs[index]
      const prev = previousById.get(job.id)
      const identity = await this.newSegmentIdentity(simpleId, prev)
      try {
        const generated = await generateSummary(
          this.deps.client,
          this.deps.modelProvider,
          job.text,
          this.deps.account.getUser,
          signal,
          this.deps.events,
          this.deps.isLoggedIn,
        )
        results[index] = {
          ...identity,
          id: job.id,
          ...generated,
          ...job.meta,
          sequence: index,
          isFinished: true,
          isError: false,
          errorCount: 0,
        }
      } catch (error) {
        if (isSummaryAbortError(error)) {
          throw error
        }
        results[index] = {
          ...identity,
          id: job.id,
          summary: '',
          summaryTokenCount: 0,
          inputTokenCount: 0,
          ...job.meta,
          sequence: index,
          isFinished: false,
          isError: true,
          errorCount: (prev?.errorCount ?? 0) + (shouldIncrementSummaryErrorCount(error) ? 1 : 0),
        }
      }
      reportDone()
      await this.persistSegment(simpleId, results[index])
    })
    return results
  }
}

const mapWithConcurrencyLimit = async <T, R>(items: T[], limit: number, mapper: (item: T) => Promise<R>): Promise<R[]> => {
  if (!containValues(items)) {
    return []
  }
  const results: R[] = new Array(items.length)
  let nextIndex = 0
  const worker = async () => {
    while (true) {
      const index = nextIndex++
      if (index >= items.length) {
        break
      }
      results[index] = await mapper(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, () => worker()))
  return results
}

const shouldIncrementSummaryErrorCount = (error: unknown): boolean => {
  if (error instanceof APIConnectionError || error instanceof APIUserAbortError) {
    return false
  }
  if (error instanceof APIError) {
    return true
  }
  if (error instanceof CustomError) {
    return (
      error.code !== 'no-ai-provider' &&
      error.code !== 'file-not-found' &&
      error.code !== 'no-ai-token' &&
      error.code !== 'reader-not-open'
    )
  }
  if (error instanceof Error) {
    const message = error.message ?? ''
    if (
      /cancelled/i.test(message) ||
      message === 'no model' ||
      message === 'no ai provider' ||
      message.startsWith('Not found ai platform:') ||
      message.startsWith('Not found ai provider:') ||
      message === 'Failed to fetch' ||
      /NetworkError|load failed|network/i.test(message)
    ) {
      return false
    }
    if (message === 'Unknown error,please retry.') {
      return true
    }
    if (error.name === 'AbortError') {
      return false
    }
  }
  const errno = getErrnoFromErrorChain(error)
  if (errno && isLikelyNetworkErrno(errno)) {
    return false
  }
  return true
}

const getErrnoFromErrorChain = (error: unknown): string | undefined => {
  let current: unknown = error
  for (let i = 0; i < 8 && current; i++) {
    const candidate = current as NodeJS.ErrnoException & { cause?: unknown }
    if (typeof candidate.code === 'string' && candidate.code.length > 0) {
      return candidate.code
    }
    current = candidate.cause
  }
  return undefined
}

const isLikelyNetworkErrno = (code: string): boolean =>
  [
    'ECONNRESET',
    'ENOTFOUND',
    'ETIMEDOUT',
    'ECONNREFUSED',
    'EAI_AGAIN',
    'ENETUNREACH',
    'EPIPE',
    'EHOSTUNREACH',
    'UND_ERR_SOCKET',
  ].includes(code)
