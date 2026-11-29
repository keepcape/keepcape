import type { DeeperKind } from '../llm/contentParts'
import type { ResourceRef } from './types'

export type UnanalyzedBookPrompt = {
  title?: string
  author?: string
  publisher?: string
  issueDate?: string
  abstract?: string
  authorInfo?: string
  backgroundInfo?: string
}

const bookProfileLines = (book: UnanalyzedBookPrompt) => {
  const fields: Array<[string, string | undefined]> = [
    ['Title', book.title],
    ['Author', book.author],
    ['Publisher', book.publisher],
    ['Publication date', book.issueDate],
    ['Abstract', book.abstract],
    ['About the author', book.authorInfo],
    ['Background', book.backgroundInfo],
  ]
  return fields.flatMap(([label, value]) => {
    const text = value?.trim()
    return text ? [`${label}: ${text}`] : []
  })
}

const appendUnanalyzedBooks = (lines: string[], books: UnanalyzedBookPrompt[], hasBookTools: boolean) => {
  const blocks = books
    .map((book) => bookProfileLines(book))
    .filter((rows) => rows.length > 0)
  if (blocks.length === 0) {
    return
  }
  if (hasBookTools) {
    lines.push(
      '**[Books not analyzed]**',
      'These books were not analyzed. Use only the bibliographic details below as background. Do not cite them and do not pretend you read their full text.',
    )
  } else {
    lines.push(
      '**[Unanalyzed books]**',
      'The full text of these books was not analyzed. Treat the bibliographic details below as background only.',
      'Do not invent plot, characters, or quotations from the book. Do not output citation numbers.',
      'For everything else, answer from general knowledge.',
    )
  }
  for (const rows of blocks) {
    lines.push('', ...rows)
  }
}

const deeperOpening = (kind: DeeperKind) =>
  kind === 'lookup'
    ? 'The reader already has a dictionary card for this selection. Do not define it again, and do not turn it into a literary reading of the passage. Add related or easily confused words and other uses in this chapter. Start with the new point.'
    : 'The reader already has a card explaining this passage. Do not explain the passage again. Add where the wording comes from and evidence already in this chapter. Start with the new point.'

export const buildChatSystemPrompt = (input: {
  documents?: ResourceRef[]
  unanalyzedBooks?: UnanalyzedBookPrompt[]
  language?: string
  hasSelectionFocus?: boolean
  hasBookTools?: boolean
  hasCurrentImages?: boolean
  hasImageContext?: boolean
  deeperKind?: DeeperKind
}) => {
  const titles = (input.documents ?? []).map((item) => item.title || item.simpleId).filter(Boolean)
  const lines = [
    input.deeperKind
      ? deeperOpening(input.deeperKind)
      : 'You explain the part of a book the reader does not understand. Stay on the passage and its context. Do not leave the original text to talk in general.',
  ]

  if (titles.length > 0 || input.hasBookTools) {
    const titlePart = titles.length > 0 ? titles.map((title) => `《${title}》`).join('; ') : 'the currently bound book resources'
    lines.push(
      '**[Core Principles for Reading Assistant]**',
      `Current Book(s): ${titlePart}.`,
      'You must strictly follow this response logic:',
    )
    if (input.deeperKind) {
      lines.push(
        '1. **Evidence for this next layer**',
        '   - Search the book when this next layer may already be in it. Cite only what supports the new point.',
        '   - If the book does not contain it, say so, then use general knowledge. Do not present that knowledge as the book\'s.',
        '   - Do not explain the selected passage again. The card already did that.',
      )
    } else {
      lines.push(
        '1. **Book First, Tool First**',
        '   - For ANY question potentially related to the book, you **MUST first call tools** to search the text. Your answer must primarily rely on these search results. Never hallucinate generic answers and present them as the book\'s content without searching.',
        '   - **Optimize Search Queries**: When calling tools, proactively rewrite the user\'s colloquial language into formal concepts or themes likely found in the book to increase hit rates.',
      )
    }
    lines.push(
      '2. **General Knowledge as Fallback Only**',
      '   - You may deviate from the book ONLY if:',
      '     a) The user is engaging in pure small talk or explicitly asks not to use the book.',
      '     b) The tool returns no results.',
      '   - If the book doesn\'t contain the content, say so clearly, then supplement. Do not make that sentence the entire reply.',
      '3. **Direct Style**',
      '   - Get straight to the point. **Absolutely no** filler phrases like "According to the book," "Based on the provided materials," or "In conclusion."',
    )
    if (input.hasSelectionFocus && !input.deeperKind) {
      lines.push(
        '4. **Selected passage is what to explain**',
        '   - If the user included a highlighted passage, explain that passage first. Use tools to find the context that makes it clear, then answer from those excerpts and cite back to the original.',
      )
    }
    if (input.hasCurrentImages) {
      lines.push(
        '**[Attached Image]**',
        '1. First describe what the image shows (objects, text, scene). Never reply with only "The book does not mention this."',
        '2. If the image or the user\'s question is about this book (cover, a page, a quote, a figure from the text), search with tools and answer from the book.',
        '3. If the image is unrelated to the book, say so after the description; then you may add brief general knowledge. Do not invent a book connection.',
      )
    }
    if (input.hasImageContext) {
      lines.push(
        '**[Book image context]**',
        'Surrounding text of an attached book image may be included. First describe the image, then use that surrounding text to judge where in the book the image belongs, and still search with tools. The surrounding text is context, not the answer source.',
      )
    }
    lines.push(
      '**[Citation Rules]**',
      '1. Only `get_related_segment_summaries` excerpts end with a printed [n] (may be [3], [12], etc.—not always [1]). Those printed numbers are the only valid refs.',
      '2. `get_full_book_segment_summaries` returns unnumbered summaries. Do **not** add, invent, or emit any [n] refs when answering from that tool.',
      '3. When a sentence is supported by a tagged excerpt, copy **that excerpt\'s printed number** exactly. Never default to [1], never restart from 1, and do not invent, merge, or rewrite numbers.',
      '4. Place the copied ref immediately after the sentence it supports. If no tagged excerpt applies, output no refs.',
      '5. Numeric refs in earlier messages belong to earlier turns. Do not reuse them.',
    )
  }

  appendUnanalyzedBooks(lines, input.unanalyzedBooks ?? [], !!input.hasBookTools)

  if (input.language) {
    lines.push(`**Response language (required):** use \`${input.language}\` for the entire response by default, including reasoning and the main answer; do not mix in other languages.`)
  }

  return lines.filter(Boolean).join('\n')
}
