import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import { getLlm } from '@/ai/llm'
import {
  clipUnstuckBlurb,
  clipUnstuckPassage,
} from './explainPassage'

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
  detail?: LookupWordDetail
  signal?: AbortSignal
} & LookupWordBookContext

export type LookupWordPromptInput = {
  passage: string
  language: string
  detail?: LookupWordDetail
} & LookupWordBookContext

export type DeeperLookupPromptInput = {
  passage: string
  language: string
  briefLookup?: string
  detailedLookup?: string
} & LookupWordBookContext

export const LOOKUP_PROMPT_REVISION = 4

const BRIEF_WORD_SENTENCE_LIMIT = 1
const BRIEF_SENTENCE_LIMIT = 2
const DETAILED_LINE_LIMIT = 3

const plainVoice =
  'Talk as if you are sitting beside the reader, and speak about the text, not about the reader. Do not say that anyone is stuck, blocked, confused, or unable to read. Never open with, or use, phrases like "what is blocking you", "the hard part is", "卡住你的是", "让你读不下去的是", or "难懂的是". Say the plain meaning directly. Do not open with a stock phrase in the reply language, such as "this passage means", "the word means", "according to the context", or "in conclusion".'

const pronunciationLine =
  'Put the pronunciation immediately after the word and before its sense, as in "ward /wɔːrd/, here a protective barrier." Use the source word\'s own language: IPA for English, tone-marked pinyin for Chinese, kana for Japanese, and the usual phonetic guide or IPA for other languages. Do not rewrite the pronunciation in the reply language. Omit it when unsure. Do not invent one. Do not place it at the end of the line or repeat it later.'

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
  const cjk = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0
  return cjk >= 12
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
      'Use this only to choose the right sense. Do not define this block. Do not spoil later text.',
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
    detail === 'detailed'
      ? 'Line 1: the sense in this sentence. For a word, put the pronunciation immediately after the word and before the sense. For a sentence, keep the pronunciation beside the hard word. Line 2: how it is used here — one collocation, or the part of speech and its role in the sentence. Line 3: either one short example fitted to this book, or the register and feeling, whichever helps more.'
      : 'For a word or short phrase, give only its sense in this sentence, plus the part of speech when that is clear. For a sentence, the first sentence says what the sentence means, and the second points at most one hard word. Do not add collocations, examples, related words, or other senses.',
    pronunciationLine,
    ...(detail === 'detailed'
      ? ['Do not repeat the pronunciation on a later line. Do not list every sense, the etymology, or confusable words.']
      : []),
    'Book blurb, era, and nearby text are for choosing the sense only. Do not recap them.',
    'Stay inside this excerpt. Do not spoil later plot, later chapters, or unseen outcomes.',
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
    'Add only the next layer: one or two related or easily confused words, with the difference; how this word is used elsewhere in this chapter, which you may look up; if another sense is easy to mix in, one sentence on why this is not that sense.',
    'When you mark a new word, put the pronunciation immediately after that word: IPA for English, tone-marked pinyin for Chinese, kana for Japanese, and the usual phonetic guide or IPA for other languages. Omit it when unsure. Do not invent one.',
    'Do not turn this into a literary reading of the passage.',
    'Do not spoil later plot, later chapters, or unseen outcomes.',
    'Do not summarize the whole book. Do not recap the blurb.',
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

export const lookupWordSystemPrompt = (detail: LookupWordDetail | undefined) =>
  detail === 'detailed'
    ? `You are a reading dictionary. Use at most 3 short lines. The first line is the sense in this sentence, with pronunciation immediately after the word and before the sense. For a sentence, keep the pronunciation beside the hard word. Then one line for how it is used here: one collocation, or the part of speech and its role. Then one line that is either a short example fitted to this book or the word's register and feeling, whichever helps more. Do not move or repeat the pronunciation at the end. Do not list every sense, etymology, or confusable words. Never summarize the book. Do not invent a pronunciation. ${plainVoice}`
    : `You are a reading dictionary. Give only the sense in this sentence. For a word or short phrase, use one sentence. For a sentence, use at most two: first what the sentence means, then at most one hard word. Put pronunciation immediately after that word and before the sense. IPA for English, tone-marked pinyin for Chinese, kana for Japanese, and the usual phonetic guide or IPA for other languages. Omit pronunciation when unsure. Do not invent one. Do not add collocations, examples, related words, or other senses. Never summarize the book. ${plainVoice}`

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

export const lookupWord = async (input: LookupWordInput): Promise<string> => {
  const passage = clipUnstuckPassage(input.passage)
  if (!passage) {
    return ''
  }
  const detail = input.detail === 'detailed' ? 'detailed' : 'brief'
  const llm = await getLlm()
  const inuse = await llm.modelProvider.getInuseModel()
  const result = await llm.client.complete({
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
        content: lookupWordSystemPrompt(detail),
      },
      {
        role: 'user',
        content: buildLookupWordPrompt({
          passage,
          language: input.responseLanguage,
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
