import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import { DefaultOfficialPlatformId, getLlm } from '@/ai/llm'
import { isLoggedIn } from '@/user'

export const UNSTUCK_MAX_SOURCE_CHARS = 1600
export const UNSTUCK_MAX_BLURB_CHARS = 1500
export const UNSTUCK_NEARBY_CHARS = 500

export type ExplainPassageDetail = 'brief' | 'detailed'

export type ExplainPassageBookContext = {
  bookTitle?: string
  author?: string
  chapterTitle?: string
  abstract?: string
  backgroundInfo?: string
  nearbyText?: string
}

export type ExplainPassageInput = {
  passage: string
  responseLanguage: string
  detail?: ExplainPassageDetail
  signal?: AbortSignal
} & ExplainPassageBookContext

export type ExplainPassagePromptInput = {
  passage: string
  language: string
  detail?: ExplainPassageDetail
} & ExplainPassageBookContext

export type DeeperExplainPromptInput = {
  passage: string
  language: string
  briefExplanation?: string
} & ExplainPassageBookContext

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

export const clipNearbyText = (
  fullText: string,
  start: number,
  end: number,
  radius = UNSTUCK_NEARBY_CHARS,
): string => {
  if (!fullText || !Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return ''
  }
  const before = fullText.slice(Math.max(0, start - radius), start).replace(/\s+/g, ' ').trim()
  const after = fullText.slice(end, Math.min(fullText.length, end + radius)).replace(/\s+/g, ' ').trim()
  return [before, after].filter(Boolean).join('\n…\n')
}

const sentenceLimit = (detail: ExplainPassageDetail | undefined) => (detail === 'detailed' ? 10 : 2)

const appendBookContext = (lines: string[], context: ExplainPassageBookContext) => {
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
      'Context only. Do not explain this block. Do not spoil later text.',
      nearby,
    )
  }
}

export const buildExplainPassagePrompt = (input: ExplainPassagePromptInput) => {
  const passage = clipUnstuckPassage(input.passage)
  const detail = input.detail === 'detailed' ? 'detailed' : 'brief'
  const lengthLine =
    detail === 'detailed'
      ? `Write 6 to 10 short sentences in ${input.language}.`
      : `Write 1 to 2 short sentences in ${input.language}.`
  const lines = [
    'The reader does not understand this passage. Explain it from this passage and its nearby context, so they can keep reading on the same page.',
    lengthLine,
    'Use nearby text only to make this passage clear. Do not explain the nearby block itself. Do not leave the passage to talk in general.',
    'Stay inside this excerpt. Do not summarize the rest of the book.',
    'Do not spoil later plot, later chapters, or unseen outcomes.',
    'Book blurb and era are orientation only. Do not recap them. Do not treat them as the answer.',
    'No headings, lists, or translator notes.',
  ]
  appendBookContext(lines, input)
  lines.push('', '### Passage', passage)
  return lines.join('\n')
}

export const buildDeeperExplainPrompt = (input: DeeperExplainPromptInput) => {
  const passage = clipUnstuckPassage(input.passage)
  const brief = input.briefExplanation?.trim()
  const lines = [
    'The reader already has a short explanation and still does not understand this same passage.',
    `Write in ${input.language}.`,
    'Explain the background, referents, and allusions this passage still needs — enough to keep reading.',
    'Do not spoil later plot, later chapters, or unseen outcomes.',
    'Do not summarize the whole book. Do not recap the blurb.',
  ]
  appendBookContext(lines, input)
  if (brief) {
    lines.push('', '### Short explanation already shown', brief)
  }
  lines.push('', '### Passage', passage)
  return lines.join('\n')
}

export const explainPassageSystemPrompt = (detail: ExplainPassageDetail | undefined) =>
  detail === 'detailed'
    ? 'The reader does not understand this passage. Explain it from this passage and its nearby context, and stay on this passage. Answer in 6-10 sentences. Never summarize the whole book. Blurb and era are orientation only.'
    : 'The reader does not understand this passage. Explain it from this passage and its nearby context, and stay on this passage. Answer in 1-2 sentences. Never summarize the whole book. Blurb and era are orientation only.'

export const normalizeExplainPassage = (
  content: string,
  detail: ExplainPassageDetail | undefined = 'brief',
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

export const needsExplainAccessChoice = async (): Promise<boolean> => {
  if (isLoggedIn()) {
    return false
  }
  const llm = await getLlm()
  const customSettings = await llm.modelProvider.getSettings(true)
  const hasCustomKey = customSettings.some((item) => !!item.apiKey?.trim())
  if (!hasCustomKey) {
    return true
  }
  const inuse = await llm.modelProvider.getInuseModel()
  if (inuse.platformId === DefaultOfficialPlatformId) {
    return true
  }
  const settings = await llm.modelProvider.getSettings()
  const setting = settings.find((item) => item.id === inuse.platformId)
  return !setting || !!setting.isOfficial
}

export const explainPassage = async (input: ExplainPassageInput): Promise<string> => {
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
    purpose: 'explain',
    responseLanguage: input.responseLanguage,
    signal: input.signal,
    quotaNotice: 'none',
    messages: [
      {
        role: 'system',
        content: explainPassageSystemPrompt(detail),
      },
      {
        role: 'user',
        content: buildExplainPassagePrompt({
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
  return normalizeExplainPassage(result.content, detail)
}
