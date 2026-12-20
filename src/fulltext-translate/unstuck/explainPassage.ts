import type { IEventEmitter } from '@foxycape/core/kernal'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import {
  DefaultOfficialPlatformId,
  useLlmClient,
  useModelProvider,
  type LlmDeps,
  type LlmModelProviderDeps,
} from '@/ai/llm'
import { isLoggedIn } from '@/user'
import { plainVoice, scenarioChoice } from './replyScenario'

export const UNSTUCK_MAX_SOURCE_CHARS = 1600
export const UNSTUCK_MAX_BLURB_CHARS = 1500
/** Nearby context on each side of a selection. CJK counts as 2 bytes, ASCII as 1. */
export const UNSTUCK_NEARBY_BYTES = 1000

export type ExplainPassageDetail = 'brief' | 'detailed'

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

export const clipUnstuckBlurb = (text: string): string => {
  const trimmed = text.trim()
  if (trimmed.length <= UNSTUCK_MAX_BLURB_CHARS) {
    return trimmed
  }
  return trimmed.slice(0, UNSTUCK_MAX_BLURB_CHARS)
}

const NEARBY_SPACE_CODE = new Set([0x09, 0x0a, 0x0d, 0x20])
const SENTENCE_END_CHAR = new Set(['.', '。', '．', '!', '！', '?', '？'])
const CLOSING_QUOTE_CHAR = new Set(['"', "'", '\u201d', '\u2019', '」', '』'])
/** A period after these tokens is not a sentence end (`Dr. Smith`). */
const PERIOD_ABBREVIATION = new Set(['dr', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'st'])

const isNearbySpace = (code: number) => NEARBY_SPACE_CODE.has(code)

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff

const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff

const nearbyUnitBytes = (code: number) => (code > 255 ? 2 : 1)

const isDigitChar = (char: string) => {
  if (!char) {
    return false
  }
  const code = char.charCodeAt(0)
  return (code >= 0x30 && code <= 0x39) || (code >= 0xff10 && code <= 0xff19)
}

const isLowerLetter = (char: string) => {
  if (!char) {
    return false
  }
  if (char >= 'a' && char <= 'z') {
    return true
  }
  return char.toLowerCase() === char && char.toUpperCase() !== char
}

const isAsciiLetter = (char: string) => {
  const code = char.charCodeAt(0)
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
}

const walkNearbyForward = (text: string, from: number, limit: number, byteBudget: number) => {
  let index = from
  let used = 0
  while (index < limit && used < byteBudget) {
    const code = text.charCodeAt(index)
    if (isNearbySpace(code)) {
      if (used + 1 > byteBudget) {
        break
      }
      let next = index + 1
      while (next < limit && isNearbySpace(text.charCodeAt(next))) {
        next += 1
      }
      used += 1
      index = next
      continue
    }
    let step = 1
    let cost = nearbyUnitBytes(code)
    if (isHighSurrogate(code) && index + 1 < limit && isLowSurrogate(text.charCodeAt(index + 1))) {
      step = 2
      cost += nearbyUnitBytes(text.charCodeAt(index + 1))
    }
    if (used + cost > byteBudget) {
      break
    }
    used += cost
    index += step
  }
  return index
}

const walkNearbyBackward = (text: string, from: number, byteBudget: number) => {
  let index = from
  let used = 0
  while (index > 0 && used < byteBudget) {
    const code = text.charCodeAt(index - 1)
    if (isNearbySpace(code)) {
      if (used + 1 > byteBudget) {
        break
      }
      let next = index - 1
      while (next > 0 && isNearbySpace(text.charCodeAt(next - 1))) {
        next -= 1
      }
      used += 1
      index = next
      continue
    }
    let step = 1
    let cost = nearbyUnitBytes(code)
    if (isLowSurrogate(code) && index >= 2 && isHighSurrogate(text.charCodeAt(index - 2))) {
      step = 2
      cost += nearbyUnitBytes(text.charCodeAt(index - 2))
    }
    if (used + cost > byteBudget) {
      break
    }
    used += cost
    index -= step
  }
  return index
}

const isAbbreviationPeriod = (text: string, index: number) => {
  let cursor = index - 1
  while (cursor >= 0 && isAsciiLetter(text[cursor])) {
    cursor -= 1
  }
  const word = text.slice(cursor + 1, index).toLowerCase()
  return word.length > 0 && PERIOD_ABBREVIATION.has(word)
}

const isPeriodBoundary = (text: string, index: number) => {
  const previous = index > 0 ? text[index - 1] : ''
  const next = index + 1 < text.length ? text[index + 1] : ''
  if (isDigitChar(previous) && isDigitChar(next)) {
    return false
  }
  let cursor = index + 1
  while (cursor < text.length && (text[cursor] === ' ' || text[cursor] === '\t')) {
    cursor += 1
  }
  if (cursor < text.length && isLowerLetter(text[cursor])) {
    return false
  }
  return !isAbbreviationPeriod(text, index)
}

const sentenceBoundaryEnd = (text: string, index: number, limit = text.length) => {
  const char = text[index]
  if (!char || index >= limit || !SENTENCE_END_CHAR.has(char)) {
    return -1
  }
  if ((char === '.' || char === '．') && !isPeriodBoundary(text, index)) {
    return -1
  }
  let end = index + 1
  while (end < limit && SENTENCE_END_CHAR.has(text[end])) {
    const next = text[end]
    if ((next === '.' || next === '．') && !isPeriodBoundary(text, end)) {
      break
    }
    end += 1
  }
  while (end < limit && CLOSING_QUOTE_CHAR.has(text[end])) {
    end += 1
  }
  return end
}

const startsAfterSentenceEnd = (text: string, index: number) => {
  if (index <= 0) {
    return true
  }
  let cursor = index - 1
  while (cursor >= 0) {
    const char = text[cursor]
    if (isNearbySpace(char.charCodeAt(0)) || CLOSING_QUOTE_CHAR.has(char)) {
      cursor -= 1
      continue
    }
    break
  }
  if (cursor < 0) {
    return true
  }
  return sentenceBoundaryEnd(text, cursor) >= 0
}

const snapNearbyBefore = (text: string, from: number, to: number) => {
  const raw = text.slice(from, to)
  if (startsAfterSentenceEnd(text, from)) {
    return raw
  }
  for (let index = from; index < to; index += 1) {
    const boundary = sentenceBoundaryEnd(text, index, to)
    if (boundary < 0) {
      continue
    }
    const snapped = text.slice(boundary, to)
    return snapped.trim() ? snapped : raw
  }
  return raw
}

const snapNearbyAfter = (text: string, from: number, to: number) => {
  let cut = -1
  for (let index = from; index < to; index += 1) {
    const boundary = sentenceBoundaryEnd(text, index, to)
    if (boundary > index) {
      cut = boundary
    }
  }
  if (cut > from) {
    return text.slice(from, cut)
  }
  return text.slice(from, to)
}

const tidyNearby = (value: string) => value.replace(/\s+/g, ' ').trim()

const skipNearbySpaces = (text: string, from: number, limit: number) => {
  let index = from
  while (index < limit && isNearbySpace(text.charCodeAt(index))) {
    index += 1
  }
  return index
}

const containingSentenceStart = (text: string, selectionStart: number) => {
  if (selectionStart <= 0 || startsAfterSentenceEnd(text, selectionStart)) {
    return skipNearbySpaces(text, selectionStart, text.length)
  }
  for (let index = selectionStart - 1; index >= 0; index -= 1) {
    const boundary = sentenceBoundaryEnd(text, index)
    if (boundary >= 0 && boundary <= selectionStart) {
      return skipNearbySpaces(text, boundary, text.length)
    }
  }
  return 0
}

const containingSentenceEnd = (text: string, selectionStart: number, selectionEnd: number) => {
  for (let index = selectionStart; index < text.length; index += 1) {
    const boundary = sentenceBoundaryEnd(text, index)
    if (boundary < selectionEnd) {
      continue
    }
    return boundary
  }
  return text.length
}

/** The sentence that contains the selection, including the selected word. */
export const clipCurrentSentence = (
  fullText: string,
  start: number,
  end: number,
): string => {
  if (!fullText || !Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return ''
  }
  const selectionStart = Math.max(0, Math.min(start, fullText.length))
  const selectionEnd = Math.max(selectionStart, Math.min(end, fullText.length))
  const sentenceStart = containingSentenceStart(fullText, selectionStart)
  const sentenceEnd = containingSentenceEnd(fullText, selectionStart, selectionEnd)
  return clipUnstuckPassage(tidyNearby(fullText.slice(sentenceStart, Math.max(sentenceStart, sentenceEnd))))
}

export const clipNearbyText = (
  fullText: string,
  start: number,
  end: number,
  byteBudget = UNSTUCK_NEARBY_BYTES,
): string => {
  if (!fullText || !Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return ''
  }
  const selectionStart = Math.max(0, Math.min(start, fullText.length))
  const selectionEnd = Math.max(selectionStart, Math.min(end, fullText.length))
  const beforeFrom = walkNearbyBackward(fullText, selectionStart, byteBudget)
  const afterTo = walkNearbyForward(fullText, selectionEnd, fullText.length, byteBudget)
  const before = tidyNearby(snapNearbyBefore(fullText, beforeFrom, selectionStart))
  const after = tidyNearby(snapNearbyAfter(fullText, selectionEnd, afterTo))
  return [before, after].filter(Boolean).join('\n…\n')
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

export const needsExplainAccessChoice = async (
  deps: LlmModelProviderDeps,
  events: Pick<IEventEmitter, 'emit'>,
): Promise<boolean> => {
  if (isLoggedIn()) {
    return false
  }
  const modelProvider = useModelProvider(deps, events)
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
  deps: LlmDeps,
  events: Pick<IEventEmitter, 'emit'>,
  input: ExplainPassageInput,
): Promise<string> => {
  const passage = clipUnstuckPassage(input.passage)
  if (!passage) {
    return ''
  }
  const uiLanguage = input.uiLanguage?.trim() || deps.locale.getCurrentLanguage() || 'en'
  const inuse = await useModelProvider(
    { kv: deps.kv, account: deps.account, locale: deps.locale },
    events,
  ).getInuseModel()
  const result = await useLlmClient(deps, events).complete({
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
