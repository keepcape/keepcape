import type { ChatCompletionContentPart, ChatCompletionMessageParam } from 'openai/resources'
import type { LlmCompleteCallbacks, LlmCompleteRequest, LlmCompleteResult, ResolveModelInput } from './types'
import type { ModelCapability } from './model/ILlmModelProvider'

export type ILlmClient = {
  complete: (
    request: LlmCompleteRequest,
    callbacks?: LlmCompleteCallbacks,
  ) => Promise<LlmCompleteResult>
  cancel: (taskId: string) => Promise<void>
  cancelAll: () => Promise<void>
  resolveModel: (
    input?: ResolveModelInput,
    messages?: ChatCompletionMessageParam[],
  ) => Promise<{ platformId: string; model: string; capability: ModelCapability }>
}

const VISION_PART_TYPES = new Set(['image_url', 'image'])
const MULTIMODAL_PART_TYPES = new Set(['image_url', 'image', 'input_audio', 'file'])

export const isVisionContentPart = (part: { type?: string } | undefined): boolean =>
  !!part?.type && VISION_PART_TYPES.has(part.type)

export const isMultimodalContentPart = (part: { type?: string } | undefined): boolean =>
  !!part?.type && MULTIMODAL_PART_TYPES.has(part.type)

const contentHasPart = (
  content: unknown,
  isMatch: (part: { type?: string } | undefined) => boolean,
): boolean => {
  if (!Array.isArray(content)) {
    return false
  }
  return content.some((part) => isMatch(part as ChatCompletionContentPart))
}

const capabilityOf = (content: unknown): ModelCapability => {
  if (contentHasPart(content, isVisionContentPart)) {
    return 'vision'
  }
  if (contentHasPart(content, isMultimodalContentPart)) {
    return 'multimodal'
  }
  return 'text'
}

const latestUserContent = (messages: ChatCompletionMessageParam[] | undefined) => {
  if (!messages?.length) {
    return undefined
  }
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === 'user') {
      return messages[index]?.content
    }
  }
  return undefined
}

export const detectModelCapability = (
  input?: string | Array<ChatCompletionContentPart>,
  messages?: ChatCompletionMessageParam[],
): ModelCapability => {
  if (input !== undefined) {
    return capabilityOf(input)
  }
  return capabilityOf(latestUserContent(messages))
}
