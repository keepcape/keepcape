import type { IEventEmitter } from '@foxycape/core/kernal'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { ILlmClient } from '@/ai/llm/ILlmClient'
import type { ILlmModelProvider } from '@/ai/llm/model/ILlmModelProvider'
import type { LlmDeps } from '@/ai/llm'
import { languageFamily } from '@/fulltext-translate/bookLanguage'
import {
  clipUnstuckBlurb,
  clipUnstuckPassage,
} from './explainPassage'
import { plainVoice, scenarioChoice } from '@/ai/chat/replyScenario'

export type { LookupWordDetail } from '@/storage/models/lookupMark'

export type LookupWordBookContext = {
  bookTitle?: string
  author?: string
  chapterTitle?: string
  bookLanguage?: string
  abstract?: string
  backgroundInfo?: string
  nearbyText?: string
  currentSentence?: string
}

export type LookupWordInput = {
  passage: string
  responseLanguage: string
  uiLanguage: string
  signal?: AbortSignal
} & LookupWordBookContext

export type LookupWordPromptInput = {
  passage: string
  language: string
  uiLanguage: string
} & LookupWordBookContext

export type DeeperLookupPromptInput = {
  passage: string
  language: string
  uiLanguage: string
  cardLookup?: string
  briefLookup?: string
  detailedLookup?: string
} & LookupWordBookContext

export const LOOKUP_PROMPT_REVISION = 14

const selectionShape =
  'A selection with no sentence-ending punctuation that is one word or a short phrase is a word. A selection that is a clause or a sentence is a sentence.'

const lookupHeadwordCore =
  'On the first match, a word or short phrase starts with the source word, then pronunciation, then part of speech, as in coldly /ˈkəʊldli/ adv. The source word, pronunciation, and part of speech are all required; if any one is missing, rewrite the whole reply. Pronunciation must be a reading of the source word, not a repeat of the source word itself. Use only the usual reading for that language. Do not invent a mixed or patched reading, and do not substitute a look-alike character from another script. If the reader cannot read that notation, one reading aid in the reply language may follow the source pronunciation. Pronunciation belongs only to the source word; do not add a reading to a gloss in the reply language. Omit pronunciation when unsure; then still give the source word and part of speech. On the second or third match, give pronunciation only for a proper name, or when the sound itself blocks understanding.'

const defaultLookupHeadword =
  `${lookupHeadwordCore} English IPA goes in slashes. Chinese uses tone-marked pinyin with no slashes. Japanese uses kana with no slashes. Do not wrap kana in slashes. Korean uses a Korean reading or the usual romanization, not a Chinese character. Other languages use the usual guide or IPA.`

const chineseLookupHeadword =
  `${lookupHeadwordCore} English IPA goes in slashes. If the book is Chinese, use tone-marked pinyin with no slashes. If the book is Japanese, use kana with no slashes, not the Chinese reading of the same character. Do not wrap kana in slashes. If the book is Korean, give a Korean reading or the usual romanization, not a repeat of the Hangul word, and not a Chinese character as the reading. Other languages use the usual guide or IPA.`

const japaneseLookupHeadword =
  `${lookupHeadwordCore} Pronounce the word in the language of the book, not in Japanese just because the reply is Japanese. If the book is Chinese, use tone-marked pinyin with no slashes, as in 味 wèi. Do not use a Japanese on-reading or kun-reading. If the book is Japanese, use kana with no slashes. Do not wrap kana in slashes. If the book is Korean, give a Korean reading or the usual romanization; do not repeat the Hangul source word as the pronunciation, and do not use a Chinese character as the reading. English IPA goes in slashes.`

const koreanLookupHeadword =
  `${lookupHeadwordCore} If the book is Chinese, use tone-marked pinyin with no slashes. If the book is Japanese, use kana with no slashes. Do not wrap kana in slashes. If the book is Korean, give a Korean reading that is not a repeat of the source word. English IPA goes in slashes.`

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

const replyLockFor = (replyLanguage: string) => {
  const family = replyLanguageFamily(replyLanguage)
  if (family === 'zh') {
    return 'Keep the whole explanation in Chinese. The headword may stay in the book\'s script; after the headword, write in Chinese.'
  }
  if (family === 'ja') {
    return 'Keep the whole explanation in Japanese. The headword may be Hangul or another script; after the headword, still write in Japanese. Do not switch the explanation to Korean or the language of the book.'
  }
  if (family === 'ko') {
    return 'Keep the whole reply in Korean. The headword may stay in the book\'s script; after the headword, write in Korean.'
  }
  return 'Keep the whole explanation in the reply language. The headword may stay in the book\'s script; after the headword, do not switch to the language of the book.'
}

const bookLanguageFamily = (bookLanguage?: string) => {
  const family = languageFamily(bookLanguage)
  if (family === 'zho' || family === 'chi') {
    return 'zh'
  }
  if (family === 'jpn') {
    return 'ja'
  }
  if (family === 'kor') {
    return 'ko'
  }
  if (family === 'eng') {
    return 'en'
  }
  return family
}

const pronunciationForBook = (bookLanguage?: string) => {
  const trimmed = bookLanguage?.trim()
  if (!trimmed) {
    return ''
  }
  const family = bookLanguageFamily(trimmed)
  if (family === 'zh') {
    return 'The book language is Chinese. Use tone-marked pinyin with no slashes.'
  }
  if (family === 'ja') {
    return 'The book language is Japanese. Use kana with no slashes. Do not wrap kana in slashes.'
  }
  if (family === 'ko') {
    return 'The book language is Korean. Give a Korean reading or the usual romanization. Do not repeat the Hangul word, and do not use a Chinese character as the reading.'
  }
  if (family === 'en') {
    return 'The book language is English. English IPA goes in slashes.'
  }
  return `The book language is ${trimmed}. Use the usual guide or IPA for that language.`
}

const cardTask =
  `${selectionShape} Keep the reply short, and make the selection clear in the current sentence. After the headword, give this sense, then in one sentence say what the sentence is saying and why this word is used here. Stop when that is clear; add one more sentence only if needed. Do not contrast a common sense. Once this sense is clear, do not add what the word does not mean. If the selection is a citation form and the sentence uses another form, explain the form that appears in the sentence. Do not give the etymology. On the second or third match, restate the sense in plainer words. For a sentence, first say what it means, then point at the one hard word.`

const deeperTask =
  'Say how this word is used elsewhere in the book, including later chapters. If a later event fixes this sense, state that fact. Do not define the word again. Do not give the etymology or the whole word family. When you mark a new word, put /pronunciation/ immediately after that word. If there is no search result, do not invent citation numbers.'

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
    { label: 'Card', text: input.cardLookup },
    { label: 'Brief', text: input.briefLookup },
    { label: 'Detailed', text: input.detailedLookup },
  ])
  lines.push('', '### Selection', passage)
  return lines.join('\n')
}

export const lookupWordSystemPrompt = (
  replyLanguage: string,
  uiLanguage: string,
  bookLanguage?: string,
) =>
  [
    'You are a reading helper. Explain the selection as it is used in the current sentence.',
    scenarioChoice(replyLanguage, uiLanguage),
    'Write the whole reply in the reply language. Even if the book is in a third language, do not switch to the language of the book.',
    replyLockFor(replyLanguage),
    lookupHeadwordFor(replyLanguage),
    pronunciationForBook(bookLanguage),
    cardTask,
    'Give only this sense. Use nearby text and the book blurb only to choose the sense and see why this word is used. If a later event fixes this sense, state that fact in half a sentence.',
    plainVoice,
    'No headings, lists, or translator notes.',
  ].filter(Boolean).join(' ')

export const normalizeLookupWord = (content: string): string => {
  const text = cleanLines(content).join(' ').replace(/\s+/g, ' ').trim()
  return joinBriefSentences(splitSentences(text))
}

export type LookupWordDeps = LlmDeps & {
  llm: ILlmClient
  modelProvider: ILlmModelProvider
}

export const lookupWord = async (
  deps: LookupWordDeps,
  _events: Pick<IEventEmitter, 'emit'>,
  input: LookupWordInput,
): Promise<string> => {
  const passage = clipUnstuckPassage(input.passage)
  if (!passage) {
    return ''
  }
  const inuse = await deps.modelProvider.getInuseModel()
  const result = await deps.llm.complete({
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
        content: lookupWordSystemPrompt(
          input.responseLanguage,
          input.uiLanguage,
          input.bookLanguage,
        ),
      },
      {
        role: 'user',
        content: buildLookupWordPrompt({
          passage,
          language: input.responseLanguage,
          uiLanguage: input.uiLanguage,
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
  return normalizeLookupWord(result.content)
}
