import type { IFileParser } from '@foxycape/core/kernal'

export type GenerateSummariesOptions = {
  /** 重试所有未完成片段，忽略 `errorCount > 3` */
  forceRetryUnfinished?: boolean
  progressCallback?: (progress: number) => void
  /** Caller owns this session. Generate must not resolve or release it. */
  session?: FileParserSession
  signal?: AbortSignal
}

export type FileParserSession = {
  fileParser: IFileParser
  simpleId?: string
  release?: () => Promise<void>
}

export type Segment = {
  id: string
  simpleId?: string
  ownerId?: string | null
  createdTime?: Date
  updatedTime?: Date
  title?: string
  navPointUrl?: string
  summary?: string
  summaryTokenCount?: number
  inputTokenCount?: number
  textLength?: number
  startFileIndex?: number
  startOffset?: number
  endFileIndex?: number
  endOffset?: number
  sequence?: number
  isFinished?: boolean
  isError?: boolean
  errorCount?: number
}

export type RelatedSegmentGeneratingCallback = (
  reasoningContent: string | undefined,
  content: string | undefined,
) => void | Promise<void>
