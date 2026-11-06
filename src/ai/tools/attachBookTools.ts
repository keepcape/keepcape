import type { ChatCompletionTool } from 'openai/resources'
import type { LlmToolCall } from '../llm/contentParts'
import type { DocumentCitation, ResourceRef } from '../chat/types'
import type { ISegmentSummaryGenerator } from '../summary/ISegmentSummaryGenerator'
import type { RelatedSegmentGeneratingCallback, Segment } from '../summary/types'
import { createCitationCollector } from '../chat/remapLocatedCitations'
import { sortSegmentsByLinearOrder } from '../summary/segmentUtil'
import { joinSegmentSummariesWithNewlines } from './segmentSummariesText'
import { fullBookSegmentSummariesTool, FULL_BOOK_SEGMENT_SUMMARIES_TOOL_NAME } from './fullBookSegmentSummariesTool'
import { relatedSegmentSummariesTool, RELATED_SEGMENT_SUMMARIES_TOOL_NAME } from './relatedSegmentSummariesTool'

const GET_SEGMENTS_TOLERATE_BAD_RATIO = 0.2
const BOOK_TOOL_POOL = 3

export const bookChatTools: ChatCompletionTool[] = [
  relatedSegmentSummariesTool,
  fullBookSegmentSummariesTool,
]

export type BookToolAttach = {
  tools: ChatCompletionTool[]
  executeToolCall: (call: LlmToolCall) => Promise<string>
  getCitations: () => DocumentCitation[]
}

export type AttachBookToolsInput = {
  resources: ResourceRef[]
  generator: ISegmentSummaryGenerator
  onRelatedReasoning?: RelatedSegmentGeneratingCallback
}

const mapPool = async <T, R>(items: T[], limit: number, mapper: (item: T) => Promise<R>): Promise<R[]> => {
  if (items.length === 0) {
    return []
  }
  const results: R[] = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor
      cursor += 1
      if (index >= items.length) {
        return
      }
      results[index] = await mapper(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

const formatRelatedSegmentSourceTexts = async (
  generator: ISegmentSummaryGenerator,
  simpleId: string,
  segments: Segment[],
): Promise<string> => {
  const parts = await Promise.all(
    segments.map(async (segment) => {
      const startFile = segment.startFileIndex
      const startOffset = segment.startOffset
      const endFile = segment.endFileIndex
      const endOffset = segment.endOffset
      if (startFile == null || startOffset == null || endFile == null || endOffset == null) {
        return ''
      }
      const excerpt = await generator.getPartialSpineText(simpleId, startFile, startOffset, endFile, endOffset, {
        appendTextLocation: true,
        convertLFToWhitespace: true,
      })
      return excerpt.trim()
    }),
  )
  return parts.filter((text) => text.length > 0).join('\n\n')
}

export const attachBookTools = (input: AttachBookToolsInput): BookToolAttach => {
  const collector = createCitationCollector()
  const resources = input.resources.filter((item) => item.simpleId)

  const getRelatedSegments = async (call: LlmToolCall) => {
    let args: { question?: unknown; query?: unknown }
    try {
      args = JSON.parse(call.function.arguments || '{}') as { question?: unknown; query?: unknown }
    } catch {
      return '(Tool error: invalid JSON arguments.)'
    }
    const namedQuestion = typeof args.question === 'string' ? args.question.trim() : ''
    const namedQuery = typeof args.query === 'string' ? args.query.trim() : ''
    const question = namedQuestion || namedQuery
    if (!question) {
      return '(No question provided for segment lookup.)'
    }
    if (resources.length === 0) {
      return '(No book is available for segment lookup.)'
    }
    try {
      const blocks = await mapPool(resources, BOOK_TOOL_POOL, async (resource) => {
        const segments = sortSegmentsByLinearOrder(
          await input.generator.getRelatedSegments(resource.simpleId, question, input.onRelatedReasoning),
        )
        const raw = await formatRelatedSegmentSourceTexts(input.generator, resource.simpleId, segments)
        const heading = resources.length > 1 ? `Source: ${resource.title || resource.simpleId}` : undefined
        return collector.append(raw, resource, heading)
      })
      const text = blocks.filter((block) => block.length > 0).join('\n\n')
      if (text.length > 0) {
        return text
      }
      return '(No relevant segment excerpts found for this question.)'
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return `(Segment lookup failed: ${message})`
    }
  }

  const getFullSegments = async () => {
    if (resources.length === 0) {
      return '(No book is available for full-book summaries.)'
    }
    try {
      const blocks = await mapPool(resources, BOOK_TOOL_POOL, async (resource) => {
        const segments = await input.generator.getSegments(resource.simpleId, GET_SEGMENTS_TOLERATE_BAD_RATIO)
        const text = joinSegmentSummariesWithNewlines(sortSegmentsByLinearOrder(segments))
        if (!text) {
          return ''
        }
        const heading = resources.length > 1 ? `Source: ${resource.title || resource.simpleId}` : undefined
        return heading ? `${heading}\n${text}` : text
      })
      const text = blocks.filter((block) => block.length > 0).join('\n\n')
      if (text.length > 0) {
        return text
      }
      return '(No full-book segment summaries available: cache empty, or too many segments still unfinished/errored.)'
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return `(Full-book segment lookup failed: ${message})`
    }
  }

  return {
    tools: bookChatTools,
    executeToolCall: async (call) => {
      const name = call.type === 'function' ? call.function?.name : undefined
      if (name === FULL_BOOK_SEGMENT_SUMMARIES_TOOL_NAME) {
        return getFullSegments()
      }
      if (name === RELATED_SEGMENT_SUMMARIES_TOOL_NAME) {
        return getRelatedSegments(call)
      }
      return `Unsupported tool: ${name ?? 'unknown'}`
    },
    getCitations: () => collector.getCitations(),
  }
}
