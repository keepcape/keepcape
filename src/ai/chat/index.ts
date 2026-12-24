export type {
  AiDraft,
  ChatScope,
  DocumentCitation,
  LlmChat,
  LlmChatType,
  LlmMessage,
  LlmMessageState,
  MessageRole,
  ResourceRef,
} from './types'
export {
  CITATION_REF_PATTERN,
  CITE_HREF_PREFIX,
  collectChatSimpleIds,
  collectCitedResourceIds,
  createImageCitation,
  createSelectionCitation,
  isImageCitation,
  formatCitationContext,
  linkifyCitationRefs,
  parseCiteHref,
  parseCitedIds,
  resolveMessageCitations,
  splitCitationText,
  stripUnmatchedCitationRefs,
  type ChatTextPart,
} from './citations'
export { createChatService } from './createChatService'
export type {
  ChatService,
  ChatServiceDeps,
  ChatPreprocessState,
  PreparedBookTools,
  PrepareBookToolsInput,
  RegenerateChatInput,
  SendChatCallbacks,
  SendChatInput,
} from './createChatService'
export { buildChatSystemPrompt } from './buildChatSystemPrompt'
export {
  RELATED_QUESTIONS_HISTORY_COUNT,
  RELATED_QUESTIONS_MAX,
  buildRelatedQuestionsSystemPrompt,
  buildRelatedQuestionsTaskPrompt,
  fetchRelatedQuestions,
  isRelatedQuestionsRequest,
  parseRelatedQuestionsFromModelText,
} from './relatedQuestions'
export type { FetchRelatedQuestionsInput, RelatedQuestionsLanguage } from './relatedQuestions'
export { createCitationCollector, remapLocatedCitations } from './remapLocatedCitations'
export { compareChatMessages, lastAssistantMessage, orderChatMessages } from '@/storage/models/llmChat'
export { dropConsecutiveUserMessages, messagesToChatHistory } from './chatHistory'
export { useChatService, resetChatService } from './useChatService'
export type { ChatServiceContextDeps } from './useChatService'
export {
  AI_PREFS_KEY,
  AI_PREFS_TABLE,
  loadAiChatPrefs,
  loadAiReplyLanguage,
  loadAiReplyLanguages,
  resolveInuseModelLabel,
  saveAiChatPrefs,
  saveAiReplyLanguage,
} from './aiPrefs'
export type { AiChatPrefs, AiReplyLanguage } from './aiPrefs'
export {
  activateWorkspaceTabForResource,
  findOpenedReader as findReaderByResourceId,
  gotoDocumentCitation,
  getReaderRelatedId as resolveReaderResourceId,
} from './gotoCitation'
