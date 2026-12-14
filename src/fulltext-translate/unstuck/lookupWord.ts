import type { IEventEmitter } from '@foxycape/core/kernal'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import { useLlmClient, useModelProvider, type LlmDeps } from '@/ai/llm'
import {
  clipUnstuckBlurb,
  clipUnstuckPassage,
} from './explainPassage'
import { plainVoice, pronunciationForm, scenarioChoice } from './replyScenario'

export type LookupWordDetail = 'brief' | 'detailed'

export type LookupWordBookContext = {
  bookTitle?: string
  author?: string
  chapterTitle?: string
  abstract?: string
  backgroundInfo?: string
  nearbyText?: string
}

export type LookupWordInput = {
  passage: string
  responseLanguage: string
  uiLanguage: string
  detail?: LookupWordDetail
  signal?: AbortSignal
} & LookupWordBookContext

export type LookupWordPromptInput = {
  passage: string
  language: string
  uiLanguage: string
  detail?: LookupWordDetail
} & LookupWordBookContext

export type DeeperLookupPromptInput = {
  passage: string
  language: string
  uiLanguage: string
  briefLookup?: string
  detailedLookup?: string
} & LookupWordBookContext

export const LOOKUP_PROMPT_REVISION = 7

const BRIEF_WORD_SENTENCE_LIMIT = 1
const BRIEF_SENTENCE_LIMIT = 2
const DETAILED_LINE_LIMIT = 3

const selectionShape =
  'A selection with no sentence-ending punctuation that is one word or a short phrase is a word. A selection that is a clause or a sentence is a sentence.'

const briefEmphasis =
  `${selectionShape} When the first or third match applies and the selection is a word: one sentence. Put the pronunciation immediately after the word, add the part of speech when that is clear, then give only its sense in this sentence. Do not add collocations, examples, or other senses. When the second match applies and the selection is a word: restate only its sense in this sentence in plainer words. Give the pronunciation only for a proper name, or when the pronunciation itself blocks understanding. When the first or third match applies and the selection is a sentence: at most two sentences. The first says what the sentence means in the reply language. The second points at most one hard word, with the pronunciation beside that word and its sense here. Do not explain grammar, omitted subjects, honorifics, or allusions. When the second match applies and the selection is a sentence: the first sentence says what the sentence is doing in plainer words, and the second points at most one hard word.`

const detailedEmphasis =
  `${selectionShape} When the first or third match applies and the selection is a word: Line 1 is the sense in this sentence, with the pronunciation immediately after the word. Line 2 is its role in this sentence, or one collocation. Line 3 is one short example fitted to this book. Mention the register only when it changes the sense. Do not repeat the pronunciation on a later line. When the second match applies and the selection is a word: Line 1 restates the sense in plainer words. Line 2 is its role in this sentence. Line 3 is the register or era only when that is what makes the sense. Skip the example unless the sense depends on a collocation. When the selection is a sentence: Line 1 is what the sentence means. Line 2 is the one hard word, with its pronunciation and its sense. Line 3 is one short example of that word fitted to this book. Do not explain grammar or allusions. Do not list every sense or the etymology.`

const deeperEmphasis =
  'Do not repeat the card\'s sense, its example, or its pronunciation. When the first or third match applies: say why this is this sense and not a nearby one; name at most one easily confused word, with the difference; say how this word is used elsewhere in the book, including later chapters. If a later event fixes this sense, state that fact. Do not lay out the whole word family. Do not give the etymology. Mention the word\'s form in one sentence only when mixing up the form would misread this sentence. When you mark a new word, put the pronunciation immediately after that word. When the second match applies, say why this is this sense and not the usual one. Mention a related word only when mixing them up would misread this sentence.'

const selectionIsSentence = (passage: string | undefined) => {
  const text = passage?.trim() ?? ''
  if (!text) {
    return true
  }
  if (/[。！？.!?]/.test(text)) {
    return true
  }
  const words = text.split(/\s+/).filter(Boolean)
  if (words.length >= 6) {
    return true
  }
  const cjk = text.match(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/g)?.length ?? 0
  return cjk >= 8
}

const splitSentences = (text: string) =>
  text
    .split(/(?<=[。！？.!?])(?:\s+)?/)
    .map((item) => item.trim())
    .filter(Boolean)

const cleanLines = (content: string) =>
  content
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\n+/)
    .map((line) => line.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').trim())
    .filter(Boolean)

const joinBriefSentences = (sentences: string[]) => {
  const joiner = sentences.some((item) => /[。！？]$/.test(item)) ? '' : ' '
  return sentences.join(joiner)
}

const normalizeDetailedLines = (content: string) => {
  const lines = cleanLines(content)
  const rows = lines.length > 1 ? lines : splitSentences(lines[0] ?? '')
  return rows.slice(0, DETAILED_LINE_LIMIT).join('\n')
}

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

const appendBookContext = (lines: string[], context: LookupWordBookContext) => {
  const title = context.bookTitle?.trim()
  const author = context.author?.trim()
  const chapter = context.chapterTitle?.trim()
  const abstract = context.abstract ? clipUnstuckBlurb(context.abstract) : ''
  const background = context.backgroundInfo ? clipUnstuckBlurb(context.backgroundInfo) : ''
  const nearby = context.nearbyText?.trim()
  if (title || author || chapter) {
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
  }
  if (abstract) {
    lines.push('', '### Blurb', abstract)
  }
  if (background) {
    lines.push('', '### Historical background', background)
  }
  if (nearby) {
    lines.push(
      '',
      '### Nearby text',
      'Use nearby text and later events to choose the right sense. Do not define this block. If a later event is why this sense is the one, say that event.',
      nearby,
    )
  }
}

export const buildLookupWordPrompt = (input: LookupWordPromptInput) => {
  const passage = clipUnstuckPassage(input.passage)
  const detail = input.detail === 'detailed' ? 'detailed' : 'brief'
  const lines = [
    'Look up this selection for the current sentence.',
    detail === 'detailed'
      ? `Write at most 3 short lines in ${input.language}, each on its own line.`
      : `If it is a word or short phrase, write one short sentence in ${input.language}. If it is a sentence, write at most two short sentences in ${input.language}.`,
    scenarioChoice(input.language, input.uiLanguage),
    detail === 'detailed' ? detailedEmphasis : briefEmphasis,
    pronunciationForm,
    'Book blurb and nearby text are for choosing the sense. Do not recap them. Do not write a separate explanation of the nearby block.',
    'If a later event fixes this sense, state that fact in half a sentence.',
    plainVoice,
    'No headings, lists, or translator notes.',
  ]
  appendBookContext(lines, input)
  lines.push('', '### Selection', passage)
  return lines.join('\n')
}

export const buildDeeperLookupPrompt = (input: DeeperLookupPromptInput) => {
  const passage = clipUnstuckPassage(input.passage)
  const lines = [
    'The reader already saw the dictionary card for this same selection and wants the next layer.',
    `Write in ${input.language}. Start with the new point. Do not open by saying the card was already shown.`,
    'Do not repeat the card\'s sense, its example, or its pronunciation at the end.',
    scenarioChoice(input.language, input.uiLanguage),
    deeperEmphasis,
    pronunciationForm,
    'Do not turn this into a literary reading of the passage.',
    'Do not recap the blurb. If a later event fixes this sense, state that fact.',
    plainVoice,
  ]
  appendBookContext(lines, input)
  appendShownCard(lines, [
    { label: 'Brief', text: input.briefLookup },
    { label: 'Detailed', text: input.detailedLookup },
  ])
  lines.push('', '### Selection', passage)
  return lines.join('\n')
}

export const lookupWordSystemPrompt = (
  detail: LookupWordDetail | undefined,
  replyLanguage: string,
  uiLanguage: string,
) => {
  const choice = scenarioChoice(replyLanguage, uiLanguage)
  return detail === 'detailed'
    ? `You are a reading dictionary. Use at most 3 short lines. ${choice} ${detailedEmphasis} Stay on this selection's sense. ${pronunciationForm} ${plainVoice}`
    : `You are a reading dictionary. Give only the sense in this sentence. For a word or short phrase, use one sentence. For a sentence, use at most two: first what the sentence means, then at most one hard word. ${choice} ${briefEmphasis} Stay on this selection's sense. ${pronunciationForm} ${plainVoice}`
}

export const normalizeLookupWord = (
  content: string,
  detail: LookupWordDetail | undefined = 'brief',
  passage?: string,
): string => {
  if (detail === 'detailed') {
    return normalizeDetailedLines(content)
  }
  const text = cleanLines(content).join(' ').replace(/\s+/g, ' ').trim()
  const limit = selectionIsSentence(passage) ? BRIEF_SENTENCE_LIMIT : BRIEF_WORD_SENTENCE_LIMIT
  return joinBriefSentences(splitSentences(text).slice(0, limit))
}

export const lookupWord = async (
  deps: LlmDeps,
  events: Pick<IEventEmitter, 'emit'>,
  input: LookupWordInput,
): Promise<string> => {
  const passage = clipUnstuckPassage(input.passage)
  if (!passage) {
    return ''
  }
  const { MemberFeatureDenied, handleMemberFeature } = await import('@/membership/featureAccess')
  if (!(await handleMemberFeature('ai'))) {
    throw new MemberFeatureDenied()
  }
  const detail = input.detail === 'detailed' ? 'detailed' : 'brief'
  const inuse = await useModelProvider(
    { kv: deps.kv, account: deps.account, locale: deps.locale },
    events,
  ).getInuseModel()
  const result = await useLlmClient(deps, events).complete({
    taskId: getRandomId(true),
    platformId: inuse.platformId,
    model: inuse.model,
    purpose: 'lookup',
    responseLanguage: input.responseLanguage,
    signal: input.signal,
    quotaNotice: 'none',
    messages: [
      {
        role: 'system',
        content: lookupWordSystemPrompt(detail, input.responseLanguage, input.uiLanguage),
      },
      {
        role: 'user',
        content: buildLookupWordPrompt({
          passage,
          language: input.responseLanguage,
          uiLanguage: input.uiLanguage,
          detail,
          bookTitle: input.bookTitle,
          author: input.author,
          chapterTitle: input.chapterTitle,
          abstract: input.abstract,
          backgroundInfo: input.backgroundInfo,
          nearbyText: input.nearbyText,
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
  return normalizeLookupWord(result.content, detail, passage)
}
