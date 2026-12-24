export type BookGlossaryKind = 'person' | 'place' | 'term' | 'other'

export type BookGlossaryEntry = {
  id: string
  source: string
  target: string
  previousTarget?: string
  aliases?: string[]
  locked: boolean
  kind?: BookGlossaryKind
}

export type BookGlossary = {
  simpleId: string
  to: string
  revision: number
  extracted: boolean
  entries: BookGlossaryEntry[]
}
