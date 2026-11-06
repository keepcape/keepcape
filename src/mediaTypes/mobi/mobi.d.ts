export type MobiSection = {
  id: number
  load: () => Promise<string>
  createDocument: () => Promise<Document>
  getHtml: () => Promise<string>
  size: number
  linear?: string
  pageSpread?: string
}

export type MobiTocItem = {
  label: string
  href: string
  subitems?: MobiTocItem[] | null
}

export type MobiResourceBytes = {
  data: Uint8Array
  type: string
}

export type MobiBook = {
  metadata: Record<string, unknown>
  sections: MobiSection[]
  toc?: MobiTocItem[]
  landmarks?: { label?: string; type?: string[]; href: string }[]
  mobi?: {
    loadResource: (index: number) => Promise<ArrayBuffer | Uint8Array>
  }
  loadResourceBlob?: (str: string) => Promise<[Blob, Element | null]>
  loadResourceBytes?: (str: string) => Promise<MobiResourceBytes>
  getCover: () => Promise<Blob | null | undefined>
  resolveHref: (href: string) =>
    | { index: number; anchor: (doc: Document) => Element | null }
    | Promise<{ index: number; anchor: (doc: Document) => Element | null } | undefined>
  destroy: () => void
}

export class MOBI {
  constructor(options: { unzlib: (data: Uint8Array, options?: unknown) => Uint8Array })
  open(file: File, onProgress?: (percentage: number) => Promise<void> | void): Promise<MobiBook>
}

export default MOBI
