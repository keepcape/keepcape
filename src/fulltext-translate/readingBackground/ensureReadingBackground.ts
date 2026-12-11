import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import { useLlmClient, useModelProvider } from '@/ai/llm'
import { resolveSummaryFileParser, useSegmentSummaryGenerator } from '@/ai/summary/useSegmentSummaryGenerator'
import {
  buildAiMetadataDocumentSection,
  flattenNavOutlineTitles,
} from '@/bookshelf/aiMetadata/aiMetadata'
import { hasUsableAiModel } from '@/bookshelf/aiMetadata/extractAiMetadata'
import { isProvisionalSimpleId } from '@/bookshelf/provisionalSimpleId'
import { useBookshelfStore } from '@/bookshelf/useBookshelfStore'
import { getHostContext, hasHostContext } from '@/hostContext'
import {
  READING_BACKGROUND_MAX_ERRORS,
  hasReadingMetadata,
  hasReadingSampleContent,
  hasUsableReadingBackground,
  parseReadingBackgroundJson,
} from './readingBackground'
import { ensureReadingBackground as enqueueReadingBackground, setReadingBackgroundRunner } from './flight'

const isEnrichingBook = (simpleId: string) => {
  const job = useBookshelfStore().aiMetadataJob
  if (!job || job.key !== simpleId) {
    return false
  }
  return job.phase === 'reading' || job.phase === 'enriching' || job.phase === 'saving'
}

const readNavTitles = async (simpleId: string) => {
  try {
    const session = await resolveSummaryFileParser(simpleId)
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

const readBookSample = async (simpleId: string) => {
  const { apiClient, account, aiQuota, storage, crypto, events, locale, httpClient } = getHostContext()
  const generator = await useSegmentSummaryGenerator({
    apiClient,
    account,
    aiQuota,
    storage,
    crypto,
    events,
    locale,
    httpClient,
  })
  const segments = await generator.getSegments(simpleId, 0.2)
  const summaries = segments.map((segment) => segment.summary?.trim() ?? '').filter(Boolean)
  if (summaries.length > 0) {
    return buildAiMetadataDocumentSection({
      text: summaries.join('\n'),
      fromSummaries: true,
      partCount: summaries.length,
      tocTitles: segments.map((segment) => segment.title?.trim() ?? '').filter(Boolean),
    })
  }
  const tocTitles = await readNavTitles(simpleId)
  const fulltext = await generator.getSpineFulltext(simpleId)
  if (!hasReadingSampleContent(fulltext, tocTitles)) {
    return ''
  }
  return buildAiMetadataDocumentSection({
    text: fulltext,
    fromSummaries: false,
    partCount: 0,
    tocTitles,
  })
}

const buildPrompt = (documentSection: string) => `Read the document and write a short orientation for a reader.

${documentSection}

Write in the language of the document.
synopsis: what the book is about, spoiler-light, at most 1000 characters.
background: the era, setting, domain, or social context, at most 1500 characters. Use an empty string when it cannot be determined.
Do not reveal later plot outcomes. Do not invent a publisher, score, or related books.

Return JSON only. No markdown fences.
{"synopsis":"...","background":"..."}`

const recordFailure = async (simpleId: string) => {
  if (!hasHostContext()) {
    return
  }
  const { storage, owner } = getHostContext()
  const ownerId = await owner.getOwnerId()
  const current = await storage.readingBackground.get(ownerId, simpleId)
  const errorCount = (current?.errorCount ?? 0) + 1
  await storage.readingBackground.save(ownerId, {
    simpleId,
    synopsis: current?.synopsis?.trim() ?? '',
    background: current?.background?.trim() ?? '',
    errorCount,
    updatedAt: Date.now(),
  })
}

const runReadingBackground = async (simpleId: string) => {
  if (!simpleId || isProvisionalSimpleId(simpleId) || !hasHostContext()) {
    return
  }
  if (isEnrichingBook(simpleId)) {
    return
  }
  const { storage, owner, account, locale, events } = getHostContext()
  const ownerId = await owner.getOwnerId()
  const resource = await storage.resource.getBySimpleId(ownerId, simpleId)
  if (!resource) {
    return
  }
  if (hasReadingMetadata(resource)) {
    return
  }
  const stored = await storage.readingBackground.get(ownerId, simpleId)
  if (hasUsableReadingBackground(stored)) {
    return
  }
  if ((stored?.errorCount ?? 0) >= READING_BACKGROUND_MAX_ERRORS) {
    return
  }
  if (!(await hasUsableAiModel({ kv: storage.kv, account, locale }, events))) {
    return
  }
  if (isEnrichingBook(simpleId)) {
    return
  }
  let sample = ''
  try {
    sample = (await readBookSample(simpleId)).trim()
  } catch {
    return
  }
  if (!sample) {
    return
  }
  if (isEnrichingBook(simpleId)) {
    return
  }
  try {
    const { apiClient, account, aiQuota, storage, locale, events } = getHostContext()
    const modelProvider = useModelProvider({ kv: storage.kv, account, locale }, events)
    const model = await modelProvider.getInuseModel()
    const response = await useLlmClient(
      { apiClient, account, aiQuota, kv: storage.kv, locale },
      events,
    ).complete({
      taskId: getRandomId(true),
      platformId: model.platformId,
      model: model.model,
      purpose: 'summary',
      quotaNotice: 'none',
      messages: [
        {
          role: 'system',
          content: 'You write a spoiler-light book orientation. Output pure JSON only.',
        },
        { role: 'user', content: buildPrompt(sample) },
      ],
      body: {
        stream: false,
        response_format: { type: 'json_object' },
        enable_thinking: false,
      },
    })
    const parsed = response.success ? parseReadingBackgroundJson(response.content ?? '') : null
    if (!parsed) {
      await recordFailure(simpleId)
      return
    }
    await storage.readingBackground.save(ownerId, {
      simpleId,
      synopsis: parsed.synopsis,
      background: parsed.background,
      errorCount: 0,
      updatedAt: Date.now(),
    })
  } catch {
    await recordFailure(simpleId)
  }
}

setReadingBackgroundRunner(runReadingBackground)

export const ensureReadingBackground = (simpleId: string) => {
  const id = simpleId.trim()
  if (!id || isProvisionalSimpleId(id)) {
    return Promise.resolve()
  }
  return enqueueReadingBackground(id)
}
