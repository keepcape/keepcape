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
