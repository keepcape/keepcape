import type { IEventEmitter, ILocale } from '@foxycape/core/kernal'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IAccount, IAiQuota } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import { loadAiReplyLanguage } from '@/ai/chat/aiPrefs'
import type { ILlmClient } from '@/ai/llm/ILlmClient'
import type { ILlmModelProvider } from '@/ai/llm/model/ILlmModelProvider'
import { resolveSummaryFileParser } from '@/ai/summary/useSegmentSummaryGenerator'
import { hasUsableAiModel } from '@/ai/llm/usableAiModel'
import type { IStorage } from '@/storage/IStorage'
import type { CoverExtractPorts } from '@/reader/HeadlessBookPorts'
import { getTextBuilder } from '@/services/texts/getTextBuilder'
import { ResumeHookCacheStore } from '@/storage/ResumeHookCacheStore'
import { isRemoteOnlyBook } from '../remoteOnlyBook'
import { ReadingSessionStore } from '@/storage/ReadingSessionStore'
import {
  HOOK_SOURCE_CHARS,
  advanceSpinePoint,
  orderPoints,
  resolveSpinePoint,
  trimRecapText,
} from './locationRange'
import { locationKey, shouldShowResumeHook } from './sessionSpan'
import type { ReadingSessionSpan, ResumeHookText } from './types'

const SYSTEM_PROMPT = [
  'You help a reader pick up a book after a break.',
  'Return one JSON object only, with keys "recap" and "hook". No markdown fences.',
  'recap: 2-4 sentences of what already happened in the already-read excerpt. No questions.',
  'hook: 1-2 sentences of the immediate situation about to unfold, based ONLY on the coming-next excerpt.',
  'Do not spoil later plot, identities, or endings. Do not quote long passages.',
].join(' ')

const parseHookJson = (raw: string): { recap: string; hook: string } | null => {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  try {
    const parsed = JSON.parse(trimmed) as { recap?: unknown; hook?: unknown }
    const recap = typeof parsed.recap === 'string' ? parsed.recap.replace(/\s+/g, ' ').trim() : ''
    const hook = typeof parsed.hook === 'string' ? parsed.hook.replace(/\s+/g, ' ').trim() : ''
    if (!recap && !hook) {
      return null
    }
    return { recap, hook }
  } catch {
    return null
  }
}

const fallbackFromSession = (session: ReadingSessionSpan, locale: ILocale): ResumeHookText => {
  const chapter = session.endChapterTitle?.trim() || session.startChapterTitle?.trim() || ''
  const recap = chapter
    ? locale.getText('bookshelf.resumeHookChapter', 'Last time you left off at {chapter}.', {
        chapter,
      })
    : locale.getText('bookshelf.resumeHookFallback', 'You can continue from where you stopped.')
  return {
    recap,
    hook: '',
    endedAt: session.endedAt,
    locationKey: locationKey(session.startLocation, session.endLocation),
  }
}

const loadSessionRangeTexts = async (
  deps: ResumeHookDeps,
  simpleId: string,
  session: ReadingSessionSpan,
) => {
  const parserSession = await resolveSummaryFileParser(deps, simpleId)
  try {
    const builder = await getTextBuilder(parserSession.fileParser, { simpleId: parserSession.simpleId })
    const rawStart = await resolveSpinePoint(builder, session.startLocation)
    const rawEnd = await resolveSpinePoint(builder, session.endLocation)
    const { start, end } = orderPoints(rawStart, rawEnd)
    const recapRaw = await builder.getPartialSpineText(start.fileIndex, start.offset, end.fileIndex, end.offset)
    const spines = await builder.getSpineTexts()
    const hookEnd = advanceSpinePoint(spines, end, HOOK_SOURCE_CHARS)
    const hookRaw = await builder.getPartialSpineText(end.fileIndex, end.offset, hookEnd.fileIndex, hookEnd.offset)
    return {
      recap: trimRecapText(recapRaw),
      hookSource: trimRecapText(hookRaw, HOOK_SOURCE_CHARS + 200),
    }
  } finally {
    await parserSession.release?.()
  }
}

export type ResumeHookDeps = CoverExtractPorts & {
  apiClient: IApiClient
  account: IAccount
  aiQuota: IAiQuota
  storage: IStorage
  locale: ILocale
  events: Pick<IEventEmitter, 'emit'>
  httpClient: IHttpClient
  isLoggedIn: () => boolean
  llm: ILlmClient
  modelProvider: ILlmModelProvider
}

export const loadOrGenerateResumeHook = async (
  deps: ResumeHookDeps,
  simpleId: string,
): Promise<ResumeHookText | null> => {
  const id = simpleId.trim()
  if (!id) {
    return null
  }
  const sessionStore = new ReadingSessionStore(deps.storage.kv)
  const cacheStore = new ResumeHookCacheStore(deps.storage.kv)
  const record = await sessionStore.get(id)
  const session = record?.lastSession
  if (!session || !shouldShowResumeHook(session.endedAt, Date.now())) {
    return null
  }
  const key = locationKey(session.startLocation, session.endLocation)
  const cached = await cacheStore.get(id)
  if (cached?.locationKey === key && (cached.recap || cached.hook)) {
    return cached
  }

  const resource = await deps.storage.resource.getBySimpleId(await deps.owner.getOwnerId(), id)
  if (await isRemoteOnlyBook(resource, deps.fileVisitor)) {
    // Not cached, so the full recap can still be written once the book is downloaded.
    return fallbackFromSession(session, deps.locale)
  }

  let texts: { recap: string; hookSource: string } | null = null
  try {
    texts = await loadSessionRangeTexts(deps, id, session)
  } catch {
    texts = null
  }
  if (!texts?.recap) {
    const fallback = fallbackFromSession(session, deps.locale)
    await cacheStore.save(id, fallback)
    return fallback
  }

  if (!(await hasUsableAiModel({ account: deps.account, modelProvider: deps.modelProvider }))) {
    const fallback = fallbackFromSession(session, deps.locale)
    await cacheStore.save(id, fallback)
    return fallback
  }

  try {
    const language = await loadAiReplyLanguage({
      httpClient: deps.httpClient,
      storage: deps.storage,
      locale: deps.locale,
    })
    const model = await deps.modelProvider.getInuseModel()
    const response = await deps.llm.complete({
      taskId: getRandomId(true),
      platformId: model.platformId,
      model: model.model,
      purpose: 'chat',
      quotaNotice: 'none',
      responseLanguage: language.code,
      messages: [
        { role: 'system', content: `${SYSTEM_PROMPT} Write both fields in ${language.title}.` },
        {
          role: 'user',
          content: [
            'Already read:',
            texts.recap,
            '',
            'Coming next (do not spoil beyond this):',
            texts.hookSource || '(none)',
          ].join('\n'),
        },
      ],
      body: {
        stream: false,
        response_format: { type: 'json_object' },
        max_completion_tokens: 400,
        enable_thinking: false,
      },
    })
    const parsed = response.success ? parseHookJson(response.content) : null
    const next: ResumeHookText = {
      recap: parsed?.recap || fallbackFromSession(session, deps.locale).recap,
      hook: parsed?.hook || '',
      endedAt: session.endedAt,
      locationKey: key,
    }
    await cacheStore.save(id, next)
    return next
  } catch {
    const fallback = fallbackFromSession(session, deps.locale)
    await cacheStore.save(id, fallback)
    return fallback
  }
}
