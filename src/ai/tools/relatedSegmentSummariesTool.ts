import type { ChatCompletionTool } from 'openai/resources'

export const RELATED_SEGMENT_SUMMARIES_TOOL_NAME = 'get_related_segment_summaries' as const

export const relatedSegmentSummariesTool: ChatCompletionTool = {
  type: 'function',
  function: {
    name: RELATED_SEGMENT_SUMMARIES_TOOL_NAME,
    description:
      'Search segments likely relevant to a specific user question, then return original book excerpts for those spans. Each excerpt is already tagged with its own printed [n] ref—copy that exact n when citing; do not default to [1]. Do NOT use for whole-book tasks: full-book summary, book review/commentary, overall themes, or when the user asks to summarize or critique the entire book without a narrow topic — use get_full_book_segment_summaries instead. In normal cases call at most once per user turn.',
    parameters: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description:
            'JSON field name must be `question`, not `query`. Retrieval text for this book, not necessarily the user’s exact wording. Rephrase the passage or point the reader does not understand into terms the book is likely to use, so the search can find the context that makes it clear. If the user highlighted a passage, include the wording and theme of that passage. Prefer keywords and phrasing the table of contents or body would plausibly use; drop pure small talk. Use a language that fits the book and search index.',
        },
      },
      required: ['question'],
    },
  },
}
