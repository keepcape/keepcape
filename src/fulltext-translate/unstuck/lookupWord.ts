import type { IEventEmitter } from '@foxycape/core/kernal'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import { useLlmClient, useModelProvider, type LlmDeps } from '@/ai/llm'
import {
  clipUnstuckBlurb,
  clipUnstuckPassage,
} from './explainPassage'
import { plainVoice, scenarioChoice } from './replyScenario'

export type LookupWordDetail = 'brief' | 'detailed'

export type LookupWordBookContext = {
  bookTitle?: string
  author?: string
  chapterTitle?: string
  abstract?: string
  backgroundInfo?: string
  nearbyText?: string
  currentSentence?: string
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

export const LOOKUP_PROMPT_REVISION = 12

const selectionShape =
  'A selection with no sentence-ending punctuation that is one word or a short phrase is a word. A selection that is a clause or a sentence is a sentence.'

const lookupHeadwordCore =
  'On the first match, a word or short phrase starts with the source word, then pronunciation, then part of speech, as in coldly /ˈkəʊldli/ adv. The source word, pronunciation, and part of speech are all required; if any one is missing, rewrite the whole reply. Pronunciation must be a reading of the source word, not a repeat of the source word itself. Do not invent a mixed or patched reading. If the reader cannot read that notation, one reading aid in the reply language may follow the source pronunciation. Pronunciation belongs only to the source word; do not add a reading to a gloss in the reply language. Omit pronunciation when unsure; then still give the source word and part of speech. On the second or third match, give pronunciation only for a proper name, or when the sound itself blocks understanding.'

const defaultLookupHeadword =
  `${lookupHeadwordCore} English IPA goes in slashes. Chinese uses tone-marked pinyin with no slashes. Japanese uses kana with no slashes. Other languages use the usual guide or IPA.`

const chineseLookupHeadword =
  `${lookupHeadwordCore} English IPA goes in slashes. If the book is Chinese, use tone-marked pinyin with no slashes. If the book is Japanese, use kana with no slashes, not the Chinese reading of the same character. If the book is Korean, give a Korean reading, not a repeat of the Hangul word. Other languages use the usual guide or IPA.`

const japaneseLookupHeadword =
  `${lookupHeadwordCore} Pronounce the word in the language of the book, not in Japanese just because the reply is Japanese. If the book is Chinese, use tone-marked pinyin with no slashes, as in 味 wèi. Do not use a Japanese on-reading or kun-reading. If the book is Japanese, use kana with no slashes. If the book is Korean, give a Korean reading or the usual romanization; do not repeat the Hangul source word as the pronunciation. English IPA goes in slashes.`

const koreanLookupHeadword =
  `${lookupHeadwordCore} Keep the whole reply in Korean. If the book is Chinese, use tone-marked pinyin with no slashes. If the book is Japanese, use kana with no slashes. If the book is Korean, give a Korean reading that is not a repeat of the source word. English IPA goes in slashes.`

const replyLanguageFamily = (replyLanguage: string) => {
  const code = replyLanguage.trim().toLowerCase().replace(/_/g, '-')
  if (code === 'zh' || code.startsWith('zh-')) {
    return 'zh'
  }
  if (code === 'ja' || code.startsWith('ja-')) {
    return 'ja'
  }
  if (code === 'ko' || code.startsWith('ko-')) {
    return 'ko'
  }
  return 'other'
}

const lookupHeadwordFor = (replyLanguage: string) => {
  const family = replyLanguageFamily(replyLanguage)
  if (family === 'zh') {
    return chineseLookupHeadword
  }
  if (family === 'ja') {
    return japaneseLookupHeadword
  }
  if (family === 'ko') {
    return koreanLookupHeadword
  }
  return defaultLookupHeadword
}

const briefTask =
  `${selectionShape} Keep the reply short, and make the selection clear in the current sentence. After the headword, give this sense, then say what the sentence is saying and why this word is used here. Stop when that is clear; add another sentence or two only if needed. On the second or third match, restate the sense in plainer words. For a sentence, first say what it means, then point at the one hard word.`

const detailedTask =
  `${selectionShape} Make the selection clear in the current sentence. Three short lines are usual; add another only if the word is still unclear. Line 1 is the headword and this sense. Line 1 keeps only this sense; do not put a contrasting common sense in parentheses. Line 2 is what the sentence is saying and the word's role in it. Line 3 is why this word is used rather than a nearby one, or one collocation. Mention register only when it changes the sense. On the second or third match, line 1 restates the sense in plainer words. For a sentence, line 1 is the meaning, line 2 is the hard word, line 3 is why that word is used here.`

const deeperTask =
  'Say why this is this sense and not a nearby one; name at most one easily confused word; say how this word is used elsewhere in the book, including later chapters. If a later event fixes this sense, state that fact. Do not give the etymology or the whole word family. When you mark a new word, put /pronunciation/ immediately after that word.'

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
  const currentSentence = context.currentSentence?.trim()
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
  if (currentSentence) {
    lines.push('', '### Current sentence', currentSentence)
  }
  if (nearby) {
    lines.push('', '### Nearby text', nearby)
  }
}

export const buildLookupWordPrompt = (input: LookupWordPromptInput) => {
  const passage = clipUnstuckPassage(input.passage)
  const lines = [
    `Write in ${input.language}.`,
    'Explain this selection as it is used in the current sentence.',
  ]
  appendBookContext(lines, input)
  lines.push('', '### Selection', passage)
  return lines.join('\n')
}

export const buildDeeperLookupPrompt = (input: DeeperLookupPromptInput) => {
  const passage = clipUnstuckPassage(input.passage)
  const lines = [
    'The reader already saw the card for this same selection and wants the next layer.',
    `Write in ${input.language}. Start with the new point.`,
    'Do not repeat the card\'s sense, its sentence explanation, its example, or its pronunciation.',
    deeperTask,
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
  const task = detail === 'detailed' ? detailedTask : briefTask
  return [
    'You are a reading helper. Explain the selection as it is used in the current sentence.',
    scenarioChoice(replyLanguage, uiLanguage),
    'Write the whole reply in the reply language. Even if the book is in a third language, do not switch to the language of the book.',
    lookupHeadwordFor(replyLanguage),
    task,
    'Give only this sense. Use nearby text and the book blurb only to choose the sense and see why this word is used. If a later event fixes this sense, state that fact in half a sentence.',
    plainVoice,
    'No headings, lists, or translator notes.',
  ].join(' ')
}

export const normalizeLookupWord = (
  content: string,
  detail: LookupWordDetail | undefined = 'brief',
): string => {
  if (detail === 'detailed') {
    return cleanLines(content).join('\n')
  }
  const text = cleanLines(content).join(' ').replace(/\s+/g, ' ').trim()
  return joinBriefSentences(splitSentences(text))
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
  return normalizeLookupWord(result.content, detail)
}
