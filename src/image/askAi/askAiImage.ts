import type { Reader } from '@foxycape/core/kernal'
import type { AiDraft } from '@/ai/chat'

export const ASK_AI_IMAGE_EVENT = 'askAiImage'

export const requestAskAiAboutImage = (reader: Reader, draft: AiDraft) => {
  reader.events.emit(ASK_AI_IMAGE_EVENT, draft)
}
