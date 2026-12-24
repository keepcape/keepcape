import type { Reader } from '@foxycape/core/kernal'
import type { AiDraft } from '@/ai/chat'

export type AskAiImageHandler = (draft: AiDraft) => void

export type IAskAiImage = {
  bind: (reader: Reader, handler: AskAiImageHandler) => () => void
  request: (reader: Reader, draft: AiDraft) => void
}
