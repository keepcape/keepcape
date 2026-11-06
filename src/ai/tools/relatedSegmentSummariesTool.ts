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
            'JSON field name must be `question`, not `query`. Retrieval text for this book, not necessarily the user’s exact wording. Rephrase or expand the user’s intent into book-relevant terms for better matching (e.g. for a money-management book, map “I only have 50,000, what should I do?” to concepts the book is likely to cover—such as how to start investing, options for small capital, allocation, or risk-appropriate methods). If the user highlighted a passage, include the theme of that passage in this field. Prefer keywords and phrasing the table of contents or body would plausibly use; drop pure small talk. Use a language that fits the book and search index.',
        },
      },
      required: ['question'],
    },
  },
}
