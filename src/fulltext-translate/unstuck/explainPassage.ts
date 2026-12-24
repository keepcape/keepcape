import type { IEventEmitter } from '@foxycape/core/kernal'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import { DefaultOfficialPlatformId } from '@/ai/llm'
import type { ILlmClient } from '@/ai/llm/ILlmClient'
import type { ILlmModelProvider } from '@/ai/llm/model/ILlmModelProvider'
import type { LlmDeps, LlmModelProviderDeps } from '@/ai/llm'
import { clipUnstuckBlurb, UNSTUCK_MAX_BLURB_CHARS } from '@/ai/chat/clipBookBlurb'
import { plainVoice, scenarioChoice } from '@/ai/chat/replyScenario'
import {
  clipCurrentSentence,
  clipNearbyText,
  UNSTUCK_NEARBY_BYTES,
} from '@/lib/clipNearbyText'

export { clipCurrentSentence, clipNearbyText, UNSTUCK_NEARBY_BYTES }

export const UNSTUCK_MAX_SOURCE_CHARS = 1600
export { clipUnstuckBlurb, UNSTUCK_MAX_BLURB_CHARS }

export type { ExplainPassageDetail } from '@/storage/models/explainMark'

export type ExplainPassageBookContext = {
  bookTitle?: string
  author?: string
  chapterTitle?: string
  bookLanguage?: string
  abstract?: string
  backgroundInfo?: string
  nearbyText?: string
  currentSentence?: string
}

export type ExplainPassageInput = {
  passage: string
  responseLanguage: string
  uiLanguage?: string
  signal?: AbortSignal
} & ExplainPassageBookContext

export type ExplainPassagePromptInput = {
  passage: string
  language: string
  uiLanguage: string
} & ExplainPassageBookContext

export type DeeperExplainPromptInput = {
  passage: string
  language: string
  uiLanguage: string
  cardExplanation?: string
  briefExplanation?: string
  detailedExplanation?: string
} & ExplainPassageBookContext

export const EXPLAIN_PROMPT_REVISION = 7

const cardTask =
  'Say directly what this passage is saying, in the reply language. Do not stop at a translation. Do not give a dictionary entry. Do not give a pronunciation by default.'

const nearbyTask =
  'Use nearby text only to fill an omitted subject, a reference, or a later fact that changes this passage. Do not explain the nearby block itself.'

const translationTask =
  'A translation alone is not an explanation. If you first give a translation, then say in the reply language the point, tone, or contradiction of this passage.'

const orderTask =
  'Do not retell the passage action by action. If you use nearby text, keep its original order and facts. Do not present a later event as if it came before.'

export const clipUnstuckPassage = (text: string): string => {
  const trimmed = text.trim()
  if (trimmed.length <= UNSTUCK_MAX_SOURCE_CHARS) {
    return trimmed
  }
  return trimmed.slice(0, UNSTUCK_MAX_SOURCE_CHARS)
}

const cleanLines = (content: string) =>
  content
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\n+/)
    .map((line) => line.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').trim())
    .filter(Boolean)

const appendShownCard = (
  lines: string[],
  shown: Array<{ label: string; text?: string }>,
) => {
  const rows = shown.flatMap((item) => {
    const text = item.text?.trim()
    return text ? [`${item.label}: ${text}`] : []
  })
  lines.push('', '### Card already shown')
  if (rows.length === 0) {
    lines.push('The card has no reply from the current prompts yet. Do not invent a card to repeat.')
    return
  }
  lines.push('Do not repeat any of this.', ...rows)
}

const appendBookContext = (
  lines: string[],
  context: ExplainPassageBookContext,
  passage?: string,
) => {
  const title = context.bookTitle?.trim()
  const author = context.author?.trim()
  const chapter = context.chapterTitle?.trim()
  const bookLanguage = context.bookLanguage?.trim()
  const abstract = context.abstract ? clipUnstuckBlurb(context.abstract) : ''
  const background = context.backgroundInfo ? clipUnstuckBlurb(context.backgroundInfo) : ''
  const currentSentence = context.currentSentence?.trim()
  const nearby = context.nearbyText?.trim()
  if (title || author || chapter || bookLanguage) {
    lines.push('', '### Book')
    if (title) {
      lines.push(`Title: ${title}`)
    }
    if (author) {
      lines.push(`Author: ${author}`)
    }
    if (chapter) {
      lines.push(`Chapter: ${chapter}`)
    }
    if (bookLanguage) {
      lines.push(`Book language: ${bookLanguage}`)
    }
  }
  if (abstract) {
    lines.push('', '### Blurb', abstract)
  }
  if (background) {
    lines.push('', '### Historical background', background)
  }
  if (currentSentence && currentSentence !== passage) {
    lines.push('', '### Current sentence', currentSentence)
  }
  if (nearby) {
    lines.push('', '### Nearby text', nearby)
  }
}

export const buildExplainPassagePrompt = (input: ExplainPassagePromptInput) => {
  const passage = clipUnstuckPassage(input.passage)
  const lines = [
    `Write in ${input.language}.`,
    'Explain the selected passage. Nearby text is context only.',
  ]
  appendBookContext(lines, input, passage)
  lines.push('', '### Passage', passage)
  return lines.join('\n')
}

export const buildDeeperExplainPrompt = (input: DeeperExplainPromptInput) => {
  const passage = clipUnstuckPassage(input.passage)
  const lines = [
    'The reader already saw the card for this same passage and wants the next layer.',
    `Write in ${input.language}. Start with the new point. Do not open by saying the card was already shown.`,
    'Do not repeat the card. Add only what it left out: where this wording or this construction comes from (an allusion, an institution, or a custom), or why this reading and not the usual one. Any evidence in the book that settles this point may be used, including a later chapter\'s identity or outcome. Look it up and cite it.',
    'If the book does not contain that, say so in one clause, then use general knowledge. Do not present that knowledge as the book\'s.',
    scenarioChoice(input.language, input.uiLanguage),
    plainVoice,
  ]
  appendBookContext(lines, input, passage)
  appendShownCard(lines, [
    { label: 'Card', text: input.cardExplanation },
    { label: 'Brief', text: input.briefExplanation },
    { label: 'Detailed', text: input.detailedExplanation },
  ])
  lines.push('', '### Passage', passage)
  return lines.join('\n')
}

export const explainPassageSystemPrompt = (
  replyLanguage: string,
  uiLanguage: string,
) =>
  [
    'You are a reading helper. Explain this passage so the reader can understand it.',
    scenarioChoice(replyLanguage, uiLanguage),
    'Write the whole reply in the reply language. Even if the book is in a third language, do not switch to the language of the book.',
    cardTask,
    nearbyTask,
    translationTask,
    orderTask,
    plainVoice,
    'No headings, lists, or translator notes.',
  ].join(' ')

export const normalizeExplainPassage = (content: string): string =>
  cleanLines(content).join(' ').replace(/\s+/g, ' ').trim()

export type ExplainAccessDeps = LlmModelProviderDeps & {
  modelProvider: Pick<ILlmModelProvider, 'getSettings' | 'getInuseModel'>
}

export type ExplainPassageDeps = LlmDeps & {
  llm: ILlmClient
  modelProvider: ILlmModelProvider
}

export const needsExplainAccessChoice = async (
  deps: ExplainAccessDeps,
  _events: Pick<IEventEmitter, 'emit'>,
): Promise<boolean> => {
  if (deps.isLoggedIn()) {
    return false
  }
  const modelProvider = deps.modelProvider
  const customSettings = await modelProvider.getSettings(true)
  const hasCustomKey = customSettings.some((item) => !!item.apiKey?.trim())
  if (!hasCustomKey) {
    return true
  }
  const inuse = await modelProvider.getInuseModel()
  if (inuse.platformId === DefaultOfficialPlatformId) {
    return true
  }
  const settings = await modelProvider.getSettings()
  const setting = settings.find((item) => item.id === inuse.platformId)
  return !setting || !!setting.isOfficial
}

export const explainPassage = async (
  deps: ExplainPassageDeps,
  _events: Pick<IEventEmitter, 'emit'>,
  input: ExplainPassageInput,
): Promise<string> => {
  const passage = clipUnstuckPassage(input.passage)
  if (!passage) {
    return ''
  }
  const uiLanguage = input.uiLanguage?.trim() || deps.locale.getCurrentLanguage() || 'en'
  const inuse = await deps.modelProvider.getInuseModel()
  const result = await deps.llm.complete({
    taskId: getRandomId(true),
    platformId: inuse.platformId,
    model: inuse.model,
    purpose: 'explain',
    responseLanguage: input.responseLanguage,
    signal: input.signal,
    quotaNotice: 'none',
    messages: [
      {
        role: 'system',
        content: explainPassageSystemPrompt(input.responseLanguage, uiLanguage),
      },
      {
        role: 'user',
        content: buildExplainPassagePrompt({
          passage,
          language: input.responseLanguage,
          uiLanguage,
          bookTitle: input.bookTitle,
          author: input.author,
          chapterTitle: input.chapterTitle,
          bookLanguage: input.bookLanguage,
          abstract: input.abstract,
          backgroundInfo: input.backgroundInfo,
          nearbyText: input.nearbyText,
          currentSentence: input.currentSentence,
        }),
      },
    ],
    body: {
      stream: false,
      enable_thinking: false,
    },
  })
  if (!result?.success) {
    return ''
  }
  return normalizeExplainPassage(result.content)
}
