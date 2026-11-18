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
} & LookupWordBookContext

export const LOOKUP_PROMPT_REVISION = 2

const sentenceLimit = (detail: LookupWordDetail | undefined) => (detail === 'detailed' ? 10 : 2)

const pronunciationLine =
  'Put the pronunciation in the same sentence as the meaning, before the sense, as in "ward /wɔːrd/ means a protective barrier." For a word or short phrase, show how that word is pronounced. For a sentence, give the sentence meaning, then the pronunciation and meaning of any words in it the reader may not know. Use the source word\'s own language: IPA for English, tone-marked pinyin for Chinese, kana for Japanese, and the usual phonetic guide or IPA for other languages. Do not rewrite the pronunciation in the reply language. Omit it when unsure. Do not invent one.'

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
    'Look up this selection as a dictionary entry for the current reading context.',
    detail === 'detailed'
      ? `Write 6 to 10 short sentences in ${input.language}. Cover the sense in context, part of speech or sentence structure, and notable words or collocations.`
      : `Write 1 to 2 short sentences in ${input.language}. If it is a word or short phrase, give its meaning in this sentence, plus part of speech when clear. If it is a sentence, explain what the sentence means, then gloss any words in it the reader may not know.`,
    pronunciationLine,
    'Book blurb, era, and nearby text are for choosing the sense only. Do not recap them.',
    'Stay inside this excerpt. Do not spoil later plot, later chapters, or unseen outcomes.',
    'No headings, lists, or translator notes.',
  ]
  appendBookContext(lines, input)
  lines.push('', '### Selection', passage)
  return lines.join('\n')
}

export const buildDeeperLookupPrompt = (input: DeeperLookupPromptInput) => {
  const passage = clipUnstuckPassage(input.passage)
  const brief = input.briefLookup?.trim()
  const lines = [
    'The reader already has a short dictionary gloss and wants a fuller lexical explanation of the same selection in the current sentence.',
    `Write in ${input.language}.`,
    'Cover the senses, grammar, and collocations this selection needs in the current sentence — enough to keep reading.',
    pronunciationLine,
    'Do not spoil later plot, later chapters, or unseen outcomes.',
    'Do not summarize the whole book. Do not recap the blurb.',
  ]
  appendBookContext(lines, input)
  if (brief) {
    lines.push('', '### Short gloss already shown', brief)
  }
  lines.push('', '### Selection', passage)
  return lines.join('\n')
}

export const lookupWordSystemPrompt = (detail: LookupWordDetail | undefined) =>
  detail === 'detailed'
    ? 'You are a reading dictionary. Give a fuller lexical explanation of one selection, including how the word is pronounced in the same sentence as its meaning. Answer in 6-10 sentences. Never summarize the book. Do not invent a pronunciation.'
    : 'You are a reading dictionary. Define one selection in its current context and include how the word is pronounced in the same sentence as its meaning. Answer in 1-2 sentences. Never summarize the book. Do not invent a pronunciation.'

export const normalizeLookupWord = (
  content: string,
  detail: LookupWordDetail | undefined = 'brief',
): string => {
  const lines = content
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\n+/)
    .map((line) => line.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').trim())
    .filter(Boolean)
  const text = lines.join(' ').replace(/\s+/g, ' ').trim()
  const sentences = text
    .split(/(?<=[。！？.!?])(?:\s+)?/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, sentenceLimit(detail))
  const joiner = sentences.some((item) => /[。！？]$/.test(item)) ? '' : ' '
  return sentences.join(joiner)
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
  return normalizeLookupWord(result.content, detail)
}
