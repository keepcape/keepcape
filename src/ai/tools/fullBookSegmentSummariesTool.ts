import type { ChatCompletionTool } from 'openai/resources'

export const FULL_BOOK_SEGMENT_SUMMARIES_TOOL_NAME = 'get_full_book_segment_summaries' as const

export const fullBookSegmentSummariesTool: ChatCompletionTool = {
  type: 'function',
  function: {
    name: FULL_BOOK_SEGMENT_SUMMARIES_TOOL_NAME,
    description:
      "Load ALL segment summaries for the current book(s) in reading order (newline-separated). These summaries have no [n] citation tags—do not invent or emit numeric refs in the answer. Prefer this tool when the user wants a whole-book view: e.g. summarize the book, review/comment on the book, overall structure, main themes end-to-end, or vague prompts like '总结' / '点评该书' / '这本书怎么样'. For a specific fact, character, or chapter topic, use get_related_segment_summaries instead. Call at most once per user turn if needed.",
    parameters: {
      type: 'object',
      properties: {},
    },
  },
}
