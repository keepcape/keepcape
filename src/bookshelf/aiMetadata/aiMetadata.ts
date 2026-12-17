import { ResponseCode } from '@/api'
import type { DocumentMetadata, RecommendedBook } from '../types'

export const AI_METADATA_MAX_ERRORS = 3
/** Flattened titles must be greater than this count to treat the TOC as useful. */
export const AI_METADATA_USEFUL_TOC_MIN_COUNT = 10
export const AI_METADATA_TOC_MAX_CHARS = 4_000
export const AI_METADATA_WITH_TOC_PREFIX = 7_000
export const AI_METADATA_WITH_TOC_SUFFIX = 3_000
export const AI_METADATA_NO_TOC_PREFIX = 20_000
export const AI_METADATA_NO_TOC_MID = 10_000
export const AI_METADATA_NO_TOC_SUFFIX = 10_000
export const AI_METADATA_SUMMARY_PREFIX = 30_000
export const AI_METADATA_SUMMARY_SUFFIX = 10_000

export type AiMetadataNavOutlineNode = {
  title?: string
  children?: AiMetadataNavOutlineNode[]
}

export type AiMetadataBookTextMode = 'summaries' | 'with-toc' | 'no-toc'

export type AiMetadataBookTextSample = {
  text: string
  clipped: boolean
  mode: AiMetadataBookTextMode
}

export type AiMetadataJobPhase = 'idle' | 'reading' | 'enriching' | 'saving' | 'needsModel' | 'failed'

export type AiMetadataFailKind = 'no-model' | 'need-login' | 'no-token' | 'network' | 'empty' | 'failed'

export type ExtractAiMetadataProgress = {
  phase: Exclude<AiMetadataJobPhase, 'idle' | 'needsModel' | 'failed'>
  percent: number
}

export type ExtractAiMetadataFailReason = 'cancelled' | AiMetadataFailKind

export type ExtractAiMetadataResult = {
  ok: boolean
  metadata?: DocumentMetadata
  reason?: ExtractAiMetadataFailReason
  message?: string
}

export type AiMetadataPort = {
  resolveUsableModel: () => Promise<
    { ok: true } | { ok: false; reason: Extract<AiMetadataFailKind, 'need-login' | 'no-token' | 'no-model'> }
  >
  extract: (options: {
    simpleId: string
    signal?: AbortSignal
    onProgress?: (progress: ExtractAiMetadataProgress) => void
  }) => Promise<ExtractAiMetadataResult>
}

export type AiMetadataJob = {
  key: string
  phase: Exclude<AiMetadataJobPhase, 'idle'>
  percent: number
  errorKind?: AiMetadataFailKind
  errorMessage?: string
  /** Only user retry / regenerate should surface a failure toast. */
  reportError?: boolean
}

export type ShouldAutoEnrichAiMetadataInput = {
  autoEnrich: boolean
  hasUsefulAiMetadata: boolean
  stopped: boolean
  errorCount: number
  hasModel: boolean
  ignoreErrorLimit?: boolean
}

export type ShouldShowAiMetadataFailureInput = {
  autoEnrich: boolean
  hasUsefulAiMetadata: boolean
  isEnriching: boolean
  jobFailed: boolean
  errorCount: number
}

export type AiMetadataStatusKind = 'hidden' | 'running' | 'failed' | 'success'

export type ResolveAiMetadataStatusKindInput = {
  isEnriching: boolean
  hasUsefulAiMetadata: boolean
  jobFailed: boolean
  needsModel: boolean
  errorCount: number
}

export const hasUsefulAiMetadata = (meta?: DocumentMetadata | null) => {
  if (!meta) {
    return false
  }
  const texts = [meta.abstract, meta.authorInfo, meta.backgroundInfo, meta.additionalInfo]
  if (texts.some((value) => typeof value === 'string' && value.trim())) {
    return true
  }
  if (meta.tags?.some((tag) => tag.trim())) {
    return true
  }
  return !!meta.recommendedBooks?.some(
    (book) => book.title?.trim() || book.author?.trim() || book.introduction?.trim(),
  )
}

export const isAiMetadataErrorLimitReached = (errorCount: number) =>
  errorCount >= AI_METADATA_MAX_ERRORS

export const shouldAutoEnrichAiMetadata = (input: ShouldAutoEnrichAiMetadataInput) =>
  input.autoEnrich &&
  !input.hasUsefulAiMetadata &&
  !input.stopped &&
  (input.ignoreErrorLimit || !isAiMetadataErrorLimitReached(input.errorCount)) &&
  input.hasModel

export const shouldShowAiMetadataFailure = (input: ShouldShowAiMetadataFailureInput) =>
  input.autoEnrich &&
  !input.hasUsefulAiMetadata &&
  !input.isEnriching &&
  (input.jobFailed || isAiMetadataErrorLimitReached(input.errorCount))

export const resolveAiMetadataStatusKind = (input: ResolveAiMetadataStatusKindInput): AiMetadataStatusKind => {
  if (input.isEnriching) {
    return 'running'
  }
  if (input.jobFailed) {
    return 'failed'
  }
  if (input.hasUsefulAiMetadata) {
    return 'success'
  }
  if (input.needsModel || isAiMetadataErrorLimitReached(input.errorCount)) {
    return 'failed'
  }
  return 'hidden'
}

export const isUsableAiModel = (input: {
  hasCustomModel: boolean
  isLoggedIn: boolean
  tokenCount: number
}) => resolveAiModelAvailability(input).ok

export const resolveAiModelAvailability = (
  input: {
    hasCustomModel: boolean
    isLoggedIn: boolean
    tokenCount: number
  },
): { ok: true } | { ok: false; reason: Extract<AiMetadataFailKind, 'need-login' | 'no-token' | 'no-model'> } => {
  if (input.hasCustomModel || (input.isLoggedIn && input.tokenCount > 0)) {
    return { ok: true }
  }
  if (!input.isLoggedIn) {
    return { ok: false, reason: 'need-login' }
  }
  if (input.tokenCount <= 0) {
    return { ok: false, reason: 'no-token' }
  }
  return { ok: false, reason: 'no-model' }
}

export const classifyAiMetadataFailure = (input: {
  code?: string
  message?: string
  isNotLogin?: boolean
  isNetwork?: boolean
}): AiMetadataFailKind => {
  if (input.isNotLogin) {
    return 'need-login'
  }
  const message = input.message?.trim() ?? ''
  const code = input.code ?? ''
  if (
    code === 'no-ai-token' ||
    String(code) === String(ResponseCode.OutofAvailableAITokenCount) ||
    /no ai token/i.test(message) ||
    /AI tokens? (is insufficient|have been used up)/i.test(message)
  ) {
    return 'no-token'
  }
  if (
    input.isNetwork ||
    message === 'Failed to fetch' ||
    /NetworkError|load failed|\bnetwork\b|ERR_NETWORK|ECONNRESET|ENOTFOUND|ETIMEDOUT|ECONNREFUSED/i.test(message)
  ) {
    return 'network'
  }
  if (
    code === 'no-ai-provider' ||
    message === 'no model' ||
    message === 'no ai provider' ||
    message.startsWith('Not found ai platform:') ||
    message.startsWith('Not found ai provider:')
  ) {
    if (/insufficient|token/i.test(message)) {
      return 'no-token'
    }
    return 'no-model'
  }
  return 'failed'
}

export const resolveAiMetadataFailNotice = (input: {
  kind?: AiMetadataFailKind
  message?: string
}): { key: string; fallback: string } => {
  switch (input.kind) {
    case 'need-login':
      return {
        key: 'bookshelf.enrichNeedsLogin',
        fallback: 'Please log in to use this feature. You can also configure your own model (no login required).',
      }
    case 'no-token':
      return { key: 'share_insufficient_ai_tokens', fallback: 'Official quota is used up' }
    case 'no-model':
      return { key: 'bookshelf.enrichNeedsModel', fallback: 'No model available' }
    case 'network':
      return {
        key: 'bookshelf.enrichNetworkError',
        fallback: 'Network error. Check your connection and try again.',
      }
    case 'empty':
      return { key: 'bookshelf.enrichNoText', fallback: 'Could not read book text' }
    default:
      break
  }
  const message = input.message?.trim() ?? ''
  if (message && !message.startsWith('{') && message !== 'Unknown error,please retry.') {
    return { key: '', fallback: message }
  }
  return { key: 'bookshelf.enrichFailed', fallback: 'Could not generate the synopsis' }
}

export const flattenNavOutlineTitles = (
  nodes: readonly AiMetadataNavOutlineNode[] | undefined,
  depth = 0,
): string[] => {
  if (!nodes?.length) {
    return []
  }
  const titles: string[] = []
  for (const node of nodes) {
    const title = node.title?.trim() ?? ''
    if (title) {
      titles.push(depth > 0 ? `${'  '.repeat(depth)}${title}` : title)
    }
    if (node.children?.length) {
      titles.push(...flattenNavOutlineTitles(node.children, depth + 1))
    }
  }
  return titles
}

export const isUsefulAiMetadataToc = (titles: readonly string[]) =>
  titles.filter((title) => title.trim()).length > AI_METADATA_USEFUL_TOC_MIN_COUNT

export const formatNavOutline = (titles: readonly string[]) => {
  const lines = titles.map((title) => title.trimEnd()).filter((title) => title.trim())
  if (!lines.length) {
    return ''
  }
  let body = lines.join('\n')
  if (body.length > AI_METADATA_TOC_MAX_CHARS) {
    body = body.slice(0, AI_METADATA_TOC_MAX_CHARS)
  }
  return `**Table of contents (${lines.length} items):**\n${body}`
}

const clipEnds = (raw: string, prefix: number, suffix: number) => {
  if (raw.length <= prefix + suffix) {
    return { text: raw, clipped: false }
  }
  return {
    text: `${raw.slice(0, prefix)}\n\n${raw.slice(-suffix)}`,
    clipped: true,
  }
}

const takeMidWindow = (raw: string, bodyStart: number, bodyEnd: number, ratio: number, size: number) => {
  const bodyLen = bodyEnd - bodyStart
  if (bodyLen <= 0 || size <= 0) {
    return ''
  }
  if (bodyLen <= size) {
    return raw.slice(bodyStart, bodyEnd)
  }
  const center = bodyStart + Math.floor(bodyLen * ratio)
  const start = Math.min(Math.max(bodyStart, center - Math.floor(size / 2)), bodyEnd - size)
  return raw.slice(start, start + size)
}

const sampleNoTocText = (raw: string) => {
  const budget =
    AI_METADATA_NO_TOC_PREFIX + AI_METADATA_NO_TOC_MID * 2 + AI_METADATA_NO_TOC_SUFFIX
  if (raw.length <= budget) {
    return { text: raw, clipped: false }
  }
  const head = raw.slice(0, AI_METADATA_NO_TOC_PREFIX)
  const tail = raw.slice(-AI_METADATA_NO_TOC_SUFFIX)
  const bodyStart = AI_METADATA_NO_TOC_PREFIX
  const bodyEnd = raw.length - AI_METADATA_NO_TOC_SUFFIX
  const mid1 = takeMidWindow(raw, bodyStart, bodyEnd, 1 / 3, AI_METADATA_NO_TOC_MID)
  const mid2 = takeMidWindow(raw, bodyStart, bodyEnd, 2 / 3, AI_METADATA_NO_TOC_MID)
  return {
    text: [
      `--- beginning ---\n${head}`,
      `--- around 1/3 ---\n${mid1}`,
      `--- around 2/3 ---\n${mid2}`,
      `--- ending ---\n${tail}`,
    ].join('\n\n'),
    clipped: true,
  }
}

export const sampleBookTextForMetadata = (text: string, mode: AiMetadataBookTextMode): AiMetadataBookTextSample => {
  const raw = text.trim()
  if (mode === 'summaries') {
    return { ...clipEnds(raw, AI_METADATA_SUMMARY_PREFIX, AI_METADATA_SUMMARY_SUFFIX), mode }
  }
  if (mode === 'with-toc') {
    return { ...clipEnds(raw, AI_METADATA_WITH_TOC_PREFIX, AI_METADATA_WITH_TOC_SUFFIX), mode }
  }
  return { ...sampleNoTocText(raw), mode }
}

export const resolveAiMetadataBookTextMode = (input: {
  fromSummaries: boolean
  tocTitles: readonly string[]
}): AiMetadataBookTextMode => {
  if (input.fromSummaries) {
    return 'summaries'
  }
  return isUsefulAiMetadataToc(input.tocTitles) ? 'with-toc' : 'no-toc'
}

const describeSampledBody = (input: {
  mode: AiMetadataBookTextMode
  clipped: boolean
  length: number
  partCount: number
}) => {
  if (input.mode === 'summaries') {
    if (!input.clipped) {
      return `**Chapter summaries (${input.partCount} parts, ${input.length} characters):**`
    }
    return `**Chapter summaries (${input.partCount} parts; first ${AI_METADATA_SUMMARY_PREFIX} and last ${AI_METADATA_SUMMARY_SUFFIX} of ${input.length} characters):**`
  }
  if (!input.clipped) {
    return `**Document text (${input.length} characters):**`
  }
  if (input.mode === 'with-toc') {
    return `**Document text (first ${AI_METADATA_WITH_TOC_PREFIX} and last ${AI_METADATA_WITH_TOC_SUFFIX} of ${input.length} characters):**`
  }
  return `**Document text (first ${AI_METADATA_NO_TOC_PREFIX}, two ${AI_METADATA_NO_TOC_MID}-character middle windows, last ${AI_METADATA_NO_TOC_SUFFIX} of ${input.length} characters):**`
}

export const buildAiMetadataDocumentSection = (input: {
  text: string
  fromSummaries: boolean
  partCount: number
  tocTitles: readonly string[]
}) => {
  const length = input.text.trim().length
  const mode = resolveAiMetadataBookTextMode(input)
  const sampled = sampleBookTextForMetadata(input.text, mode)
  const tocBlock = formatNavOutline(input.tocTitles)
  const body = `${describeSampledBody({
    mode,
    clipped: sampled.clipped,
    length,
    partCount: input.partCount,
  })}\n${sampled.text}`
  return tocBlock ? `${tocBlock}\n\n${body}` : body
}

const asTrimmed = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : '')

export const parseRecommendedBooks = (value: unknown): RecommendedBook[] | undefined => {
  if (!Array.isArray(value)) {
    return undefined
  }
  const books = value.flatMap((item) => {
    if (!item || typeof item !== 'object') {
      return []
    }
    const record = item as Record<string, unknown>
    const title = asTrimmed(record.title)
    const author = asTrimmed(record.author)
    const introduction = asTrimmed(record.introduction)
    if (!title && !author && !introduction) {
      return []
    }
    return [{ title, author, introduction }]
  })
  return books.length ? books : undefined
}

export const parseAiMetadataJson = (content: string): DocumentMetadata | null => {
  if (!content.trim()) {
    return null
  }
  let raw = content.trim()
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fenced?.[1]) {
    raw = fenced[1].trim()
  }
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') {
    return null
  }
  const metadata: DocumentMetadata = {}
  const title = asTrimmed(parsed.title)
  const author = asTrimmed(parsed.author)
  const issueDate = asTrimmed(parsed.issueDate)
  const publisher = asTrimmed(parsed.publisher)
  const abstract = asTrimmed(parsed.abstract)
  const authorInfo = asTrimmed(parsed.authorInfo)
  const backgroundInfo = asTrimmed(parsed.backgroundInfo)
  const additionalInfo = asTrimmed(parsed.additionalInfo)
  const score = typeof parsed.score === 'number' && Number.isFinite(parsed.score) ? parsed.score : undefined
  const books = parseRecommendedBooks(parsed.recommendedBooks)
  const tags = Array.isArray(parsed.tags)
    ? parsed.tags.filter((tag): tag is string => typeof tag === 'string').map((tag) => tag.trim()).filter(Boolean)
    : []
  if (title) {
    metadata.title = title
  }
  if (author) {
    metadata.author = author
  }
  if (issueDate) {
    metadata.issueDate = issueDate
  }
  if (publisher) {
    metadata.publisher = publisher
  }
  if (abstract) {
    metadata.abstract = abstract
  }
  if (score != null && score >= 1 && score <= 10) {
    metadata.score = score
  }
  if (authorInfo) {
    metadata.authorInfo = authorInfo
  }
  if (backgroundInfo) {
    metadata.backgroundInfo = backgroundInfo
  }
  if (books) {
    metadata.recommendedBooks = books
  }
  if (additionalInfo) {
    metadata.additionalInfo = additionalInfo
  }
  if (tags.length) {
    metadata.tags = tags
  }
  return hasUsefulAiMetadata(metadata) || metadata.title || metadata.author || metadata.publisher || metadata.issueDate || metadata.score
    ? metadata
    : null
}

export const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) {
    const error = new DOMException('The operation was aborted.', 'AbortError')
    throw error
  }
}

export const isAbortError = (error: unknown) =>
  (error instanceof DOMException && error.name === 'AbortError') ||
  (error instanceof Error && error.name === 'AbortError')
