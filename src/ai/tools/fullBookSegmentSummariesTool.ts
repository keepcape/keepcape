import type { ChatCompletionTool } from 'openai/resources'

export const FULL_BOOK_SEGMENT_SUMMARIES_TOOL_NAME = 'get_full_book_segment_summaries' as const

export const fullBookSegmentSummariesTool: ChatCompletionTool = {
  type: 'function',
  function: {
    name: FULL_BOOK_SEGMENT_SUMMARIES_TOOL_NAME,
    description:
      'Load ALL segment summaries for the current book(s) in reading order (newline-separated). These summaries have no [n] citation tags—do not invent or emit numeric refs in the answer. Use this only when the user explicitly asks for a whole-book view. By default, locate the passage or a narrow question with get_related_segment_summaries instead. Do not treat a whole-book summary or review as the normal task. Call at most once per user turn if needed.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
}
