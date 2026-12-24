import type { Reader } from '@foxycape/core/kernal'
import type { AiDraft } from '@/ai/chat'
import type { AskAiImageHandler, IAskAiImage } from './IAskAiImage'

export type { AskAiImageHandler, IAskAiImage } from './IAskAiImage'

export const createAskAiImage = (): IAskAiImage => {
  const handlers = new WeakMap<Reader, AskAiImageHandler>()
  return {
    bind: (reader, handler) => {
      handlers.set(reader, handler)
      return () => {
        if (handlers.get(reader) === handler) {
          handlers.delete(reader)
        }
      }
    },
    request: (reader, draft: AiDraft) => {
      handlers.get(reader)?.(draft)
    },
  }
}
