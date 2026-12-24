export type ExplainPassageDetail = 'brief' | 'detailed'

export type ExplainRecord = {
  id: string
  detail: ExplainPassageDetail
  explanation: string
  promptRevision?: number
  updatedAt: number
}

export type ExplainMark = {
  markId: string
  simpleId: string
  text: string
  results: ExplainRecord[]
  url?: string
  pageNumber?: number
  fileIndex?: number
  startTextOffset?: number
  endTextOffset?: number
  snippet?: string
  navUrl?: string
  navTitle?: string
  resourceTitle?: string
  createdAt: number
  updatedAt: number
  ownerId?: string
}
