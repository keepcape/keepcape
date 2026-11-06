export const FB2_BINARY_PREFIX: 'fb2-bin/'

export type Fb2Binary = {
  bytes: Uint8Array
  type: string
}

export type Fb2Section = {
  id: number
  load: () => string
  createDocument: () => Document
  getHtml: () => string
  size: number
  linear?: string
}

export type Fb2TocItem = {
  label: string
  href: string
  subitems: Fb2TocItem[] | null
}

export type Fb2Book = {
  metadata: Record<string, unknown>
  sections: Fb2Section[]
  toc: Fb2TocItem[]
  getBinary: (id: string) => Fb2Binary | null
  getCover: () => Blob | null
  resolveHref: (href: string) => {
    index: number
    anchor: (doc: Document) => Element | null
  }
  splitTOCHref: (href: string) => number[]
  getTOCFragment: (doc: Document, id: string) => Element | null
  destroy: () => void
}

export function makeFB2(file: Blob): Promise<Fb2Book>
