export type LookupWordDetail = 'brief' | 'detailed'

export type LookupRecord = {
  id: string
  detail: LookupWordDetail
  lookup: string
  promptRevision?: number
  updatedAt: number
}

export type LookupMark = {
  markId: string
  simpleId: string
  text: string
  results: LookupRecord[]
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
