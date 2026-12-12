import type { ChatCompletionMessageParam } from 'openai/resources'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { ILlmClient } from '../llm'

export const RELATED_QUESTIONS_HISTORY_COUNT = 8
export const RELATED_QUESTIONS_MAX = 3

export type RelatedQuestionsLanguage = {
  code?: string
  title?: string
}

export const parseRelatedQuestionsFromModelText = (content: string): string[] | null => {
  if (!content?.trim()) {
    return null
  }
  let raw = content.trim()
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  if (fenceMatch) {
    raw = fenceMatch[1].trim()
  }
  const tryFromParsed = (parsed: unknown): string[] | null => {
    if (Array.isArray(parsed)) {
      const questions = parsed
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
      return questions.length ? questions.slice(0, RELATED_QUESTIONS_MAX) : []
    }
    if (parsed && typeof parsed === 'object' && 'questions' in parsed) {
      const value = (parsed as { questions: unknown }).questions
      if (!Array.isArray(value)) {
        return null
      }
      const questions = value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
      return questions.slice(0, RELATED_QUESTIONS_MAX)
    }
    return null
  }
  const parseJson = (text: string): string[] | null => {
    try {
      return tryFromParsed(JSON.parse(text) as unknown)
    } catch {
      return null
    }
  }
  const direct = parseJson(raw)
  if (direct !== null) {
    return direct
  }
  const objectMatch = raw.match(/\{[\s\S]*\}/)
  if (objectMatch) {
    const fromObject = parseJson(objectMatch[0])
    if (fromObject !== null) {
      return fromObject
    }
  }
  const arrayMatch = raw.match(/\[[\s\S]*\]/)
  if (arrayMatch) {
    const fromArray = parseJson(arrayMatch[0])
    if (fromArray !== null) {
      return fromArray
    }
  }
  return null
}

export const buildRelatedQuestionsTaskPrompt = (language?: RelatedQuestionsLanguage) => {
  const title = language?.title?.trim() || language?.code?.trim() || ''
  const code = language?.code?.trim() || title
  const lines = [
    'You are performing a structured extraction task (not chatting with the user).',
    'Based on the conversation history above, generate follow-up questions about what in the passage or the latest answer may still be unclear.',
    'Prefer a question about a word\'s sense, who did the action, or one allusion that is still unexplained. The question sentence is in the reply language; it may quote a source word.',
    'Stay on that same passage or answer. Do not suggest after-reading plans or life-application questions.',
    'Do not continue as the assistant, evaluate the user, analyze in bullet points, or answer questions.',
    'Do not output anything outside JSON (no preamble such as OK, sure, etc.).',
    'Weight the most recent completed assistant reply highest; earlier turns are background only.',
    'Put 1–3 strings in `questions`, or `[]` if none apply.',
    'Output only one JSON object with root key `questions` (string array), e.g. {"questions":["Question one?","Question two?"]}',
    'Each string must be a complete, clickable question; omit in-book position markers (e.g. f5-123-165 or [f…]).',
  ]
  if (title) {
    lines.push(`**Question text language: use \`${title}\` throughout.**`)
  }
  if (title || code) {
    lines.push(
      `**If the user has not explicitly specified a response language in the content, you must use ${title || code}${code && title && code !== title ? `(${code})` : ''}.**`,
    )
  }
  lines.push(
    '【JSON only, no natural language】Output only one JSON object: {"questions":["..."]}. Do not repeat the transcript, answer, or greet.',
  )
  return lines.join('\n')
}

export const buildRelatedQuestionsSystemPrompt = (language?: RelatedQuestionsLanguage) => {
  const title = language?.title?.trim() || language?.code?.trim() || ''
  const lines = [
    'You extract follow-up questions about what is still unclear in the passage just discussed.',
    'Prefer a question about a word\'s sense, who did the action, or one allusion that is still unexplained.',
    'Do not answer the user, call tools, or continue the chat.',
    'Output only one JSON object: {"questions":["..."]}.',
  ]
  if (title) {
    lines.push(`Write each question in ${title}.`)
  }
  return lines.join('\n')
}

export type FetchRelatedQuestionsInput = {
  client: ILlmClient
  platformId: string
  model: string
  history: ChatCompletionMessageParam[]
  language?: RelatedQuestionsLanguage
  responseLanguage?: string
}

const completeRelatedQuestions = async (
  input: FetchRelatedQuestionsInput,
  useJsonObject: boolean,
) =>
  input.client.complete({
    taskId: getRandomId(true),
    platformId: input.platformId,
    model: input.model,
    purpose: 'chat',
    quotaNotice: 'none',
    responseLanguage: input.responseLanguage,
    messages: [
      { role: 'system', content: buildRelatedQuestionsSystemPrompt(input.language) },
      ...input.history.slice(-RELATED_QUESTIONS_HISTORY_COUNT),
      { role: 'user', content: buildRelatedQuestionsTaskPrompt(input.language) },
    ],
    body: {
      stream: false,
      enable_thinking: false,
      thinking: { type: 'disabled' },
      ...(useJsonObject ? { response_format: { type: 'json_object' as const } } : {}),
    },
  })

export const fetchRelatedQuestions = async (
  input: FetchRelatedQuestionsInput,
): Promise<string[] | null> => {
  if (!input.platformId || !input.model || input.history.length === 0) {
    return null
  }
  const run = async (useJsonObject: boolean) => {
    const result = await completeRelatedQuestions(input, useJsonObject)
    if (!result?.success || result.content == null) {
      return null
    }
    return parseRelatedQuestionsFromModelText(result.content)
  }
  try {
    const first = await run(true)
    if (first !== null) {
      return first
    }
  } catch {
    // some models reject response_format; retry without it
  }
  try {
    return await run(false)
  } catch {
    return null
  }
}

export const isRelatedQuestionsRequest = (request: {
  body?: { response_format?: { type?: string } }
  messages?: Array<{ role?: string; content?: unknown }>
}) => {
  if (request.body?.response_format?.type === 'json_object') {
    return true
  }
  const system = request.messages?.find((item) => item.role === 'system')
  const content = typeof system?.content === 'string' ? system.content : ''
  return content.includes('extract follow-up questions')
}
