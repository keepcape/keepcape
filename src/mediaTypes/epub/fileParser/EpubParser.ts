import type { Entry, FileEntry, ZipReader } from '@zip.js/zip.js'
import type { IByteSource } from '@foxycape/core/kernal/io/IByteSource'
import { toBlob } from '@foxycape/core/kernal/common/buffer'
import { convertUint8ArrayToString } from '@foxycape/core/kernal/common/encoding'
import { getFileName } from '@foxycape/core/kernal/common/path'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { getFullUrl } from '@foxycape/core/kernal/common/url'
import { getImageSize } from '@foxycape/core/kernal/html/image'
import { getElementsByTagName } from '@foxycape/core/kernal/html/finder'
import { getFormatDocumentAsync } from '@foxycape/core/kernal/html/parser'
import { fillMetadata, type FileByteRange, type IDisposable, Metadata, Nav, NavPoint } from '@foxycape/core/kernal'
import { loadZip } from '@/zip/loadZip'
import { ByteSourceReader } from './ByteSourceReader'

const META_INF_CONTAINER = 'META-INF/container.xml'

const isZipFile = (entry: Entry): entry is FileEntry => !entry.directory

class FileRangeFilled extends Error {
  constructor() {
    super('file-byte-range-filled')
    this.name = 'FileRangeFilled'
  }
}

/** Inflate from the entry's first byte and keep only `[0, endOffset)`. */
const readEntryPrefix = async (entry: FileEntry, endOffset: number): Promise<Uint8Array> => {
  const { Writer } = await loadZip()
  const chunks: Uint8Array[] = []
  let written = 0
  const writer = new Writer<Uint8Array>()
  writer.writeUint8Array = async (array: Uint8Array) => {
    const remaining = endOffset - written
    if (remaining <= 0) {
      throw new FileRangeFilled()
    }
    const take = Math.min(remaining, array.byteLength)
    const copy = new Uint8Array(take)
    copy.set(array.subarray(0, take))
    chunks.push(copy)
    written += take
    if (written >= endOffset) {
      throw new FileRangeFilled()
    }
  }
  writer.getData = async () => {
    const out = new Uint8Array(written)
    let offset = 0
    for (const chunk of chunks) {
      out.set(chunk, offset)
      offset += chunk.byteLength
    }
    return out
  }
  try {
    return await entry.getData(writer)
  } catch (error) {
    if (written >= endOffset) {
      return writer.getData()
    }
    throw error
  }
}

const localTexts = (root: Element | undefined, localName: string) => {
  if (!root) {
    return []
  }
  return Array.from(getElementsByTagName(root, localName, true))
    .map((element) => element.textContent?.trim() ?? '')
    .filter(Boolean)
}

const metaValue = (root: Element | undefined, names: string[]) => {
  if (!root) {
    return ''
  }
  const wanted = new Set(names.map((name) => name.toLowerCase()))
  for (const element of Array.from(getElementsByTagName(root, 'meta', true))) {
    const key = (
      element.getAttribute('name') ??
      element.getAttribute('property') ??
      ''
    ).toLowerCase()
    if (!wanted.has(key)) {
      continue
    }
    const value = (element.getAttribute('content') ?? element.textContent ?? '').trim()
    if (value) {
      return value
    }
  }
  return ''
}

const pickIsbn = (root: Element | undefined, identifiers: string[]) => {
  const elements = root ? Array.from(getElementsByTagName(root, 'identifier', true)) : []
  for (const element of elements) {
    const scheme = (element.getAttribute('opf:scheme') ?? element.getAttribute('scheme') ?? '').toLowerCase()
    const id = (element.getAttribute('id') ?? '').toLowerCase()
    const text = element.textContent?.trim() ?? ''
    if (scheme.includes('isbn') || id.includes('isbn') || /isbn/i.test(text)) {
      return text.replace(/^(?:urn:)?isbn[:\s-]*/i, '').trim()
    }
  }
  const match = identifiers.find((value) => /^(?:urn:isbn:)?[\d-]{10,17}x?$/i.test(value.replace(/\s/g, '')))
  return match?.replace(/^(?:urn:)?isbn[:\s-]*/i, '').trim() ?? ''
}

const parseOpfMetadata = (root: Element | undefined) => {
  const identifiers = localTexts(root, 'identifier')
  return {
    title: localTexts(root, 'title')[0],
    author: localTexts(root, 'creator'),
    contributor: localTexts(root, 'contributor'),
    publisher: localTexts(root, 'publisher')[0],
    published: localTexts(root, 'date')[0],
    modified: metaValue(root, ['dcterms:modified']),
    language: localTexts(root, 'language')[0],
    identifier: identifiers[0],
    isbn: pickIsbn(root, identifiers),
    subject: localTexts(root, 'subject'),
    description: localTexts(root, 'description')[0],
    rights: localTexts(root, 'rights')[0],
    source: localTexts(root, 'source')[0],
    series: metaValue(root, ['calibre:series', 'belongs-to-collection']),
    seriesIndex: metaValue(root, ['calibre:series_index']),
  }
}

export class EpubParser implements IDisposable {
  private zipReader: ZipReader<IByteSource> | undefined
  private readonly entries = new Map<string, FileEntry>()
  private currentOpf: EpubOpf
  private currentNav: EpubNav
  private readonly fileSize: number

  constructor(private readonly source: IByteSource) {
    this.fileSize = source.size
  }

  async dispose(): Promise<void> {
    const reader = this.zipReader
    this.zipReader = undefined
    this.entries.clear()
    this.currentNav = null
    this.currentOpf = null
    try {
      await reader?.close()
    } catch {
      // Already closed.
    }
    await this.source.close()
  }

  async load() {
    if (!this.source) {
      throw new Error('data is null')
    }

    const { ZipReader } = await loadZip()
    const reader = new ZipReader(new ByteSourceReader(this.source))
    try {
      const entries = await reader.getEntries()
      for (const entry of entries) {
        if (!isZipFile(entry)) {
          continue
        }
        this.entries.set(entry.filename, entry)
      }
      this.zipReader = reader
    } catch(e) {
      try {
        await reader.close()
      } catch {
        // Already closed.
      }
      console.error(e)
      throw new Error("epub's format is not corrected,please check it")
    }

    const opfPath = await this.getOpfPath()
    this.currentOpf = new EpubOpf(this, opfPath)
    this.currentNav = new EpubNav(this, this.currentOpf)
  }

  get opf() {
    return this.currentOpf
  }

  get nav() {
    return this.currentNav
  }

  private async getOpfPath(): Promise<string> {
    const dom = await this.getDocument(META_INF_CONTAINER)
    const rootfiles = getElementsByTagName(dom, 'rootfile', true)
    for (let i = 0; i < rootfiles.length; i++) {
      const rootfile = rootfiles[i]
      if ((rootfile.getAttribute('media-type') ?? '').toLowerCase() == 'application/oebps-package+xml') {
        return rootfile.getAttribute('full-path')
      }
    }
    return rootfiles[0].getAttribute('full-path')
  }

  private async getDocument(path: string) {
    const bytes = await this.getFileBytes(path)
    const html = convertUint8ArrayToString(bytes)
    return await getFormatDocumentAsync(html)
  }

  async getFileBytes(key: string, range?: FileByteRange): Promise<Uint8Array> {
    const entry = this.findEntry(this.normalizeZipPath(key))
    if (!entry) {
      return new Uint8Array()
    }
    const endOffset = range?.endOffset
    if (endOffset != null && endOffset <= 0) {
      return new Uint8Array()
    }
    const uncompressedSize = entry.uncompressedSize
    // Deflate has to start at byte 0. Stop once endOffset uncompressed bytes are out;
    // bytes before startOffset are dropped later by getFile.
    if (
      endOffset == null ||
      !Number.isFinite(endOffset) ||
      !Number.isFinite(uncompressedSize) ||
      uncompressedSize <= 0 ||
      endOffset >= uncompressedSize
    ) {
      const { Uint8ArrayWriter } = await loadZip()
      return entry.getData(new Uint8ArrayWriter())
    }
    return readEntryPrefix(entry, endOffset)
  }

  /** Uncompressed entry size from the zip central directory. Missing entries are 0. */
  getUncompressedSize(key: string): number {
    return this.findEntry(this.normalizeZipPath(key))?.uncompressedSize ?? 0
  }

  private findEntry(path: string): FileEntry | undefined {
    const direct = this.entries.get(path)
    if (direct) {
      return direct
    }
    const decoded = this.entries.get(decodeURIComponent(path))
    if (decoded) {
      return decoded
    }
    return this.entries.get(path.replace(/\//g, '\\'))
  }

  private normalizeZipPath = (key: string) => {
    const url = getFullUrl(key)
    let path = url.pathname
    if (path.indexOf('/') == 0) {
      path = path.substring(1)
    }
    return path
  }

  async getMetadata(): Promise<Metadata> {
    try {
      const metadata = new Metadata()
      metadata.size = this.fileSize
      const metadataElement = getElementsByTagName(await this.opf.getDocument(), 'metadata', true)?.item(0)
      return fillMetadata(metadata, parseOpfMetadata(metadataElement))
    } catch {
      console.warn('parse metadata failed')
      return null
    }
  }

  async getCover(fallbackToContent?: boolean) {
    const doc = await this.opf.getDocument()
    const items = await this.opf.getManifestItems()
    let cover: Element
    const coverId = Array.from(getElementsByTagName(doc, 'meta', true))
      .find((x) => x.getAttribute('name') == 'cover')
      ?.getAttribute('content')
    if (coverId) {
      cover = items.find((x) => x.getAttribute('id') == coverId)
    }
    if (!cover) {
      cover = items.find((x) => x.getAttribute('properties') == 'cover-image')
    }
    if (!cover) {
      if (fallbackToContent) {
        const imageItems = Array.from(
          doc.querySelectorAll("[media-type='image/jpeg'],[media-type='image/png']"),
        )
        cover = await this.getCoverItemFromSpineFile()

        if (!cover) {
          for (let i = 0; i < imageItems.length; i++) {
            const imageItem = imageItems[i]
            const imagePath = this.getRelativePath(getFullUrl(this.opf.root + imageItem.getAttribute('href')))
            const imageMediaType = imageItem.getAttribute('media-type')
            const imageData = await this.getFileBytes(imagePath)
            const blob = toBlob(imageData, { type: imageMediaType })
            const coverUrl = URL.createObjectURL(blob)
            try {
              const result = await getImageSize(coverUrl)
              if (result.width > 300 && result.height > 250) {
                cover = imageItem
                break
              }
            } catch {
              //
            } finally {
              URL.revokeObjectURL(coverUrl)
            }
          }
        }
      }
      if (!cover) {
        return null
      }
    }
    const path = this.getRelativePath(getFullUrl(this.opf.root + cover.getAttribute('href')))
    const mediaType = cover.getAttribute('media-type')
    return { data: await this.getFileBytes(path), mediaType }
  }

  private getCoverItemFromSpineFile = async () => {
    const doc = await this.opf.getDocument()
    const imageItems = Array.from(doc.querySelectorAll("[media-type='image/jpeg'],[media-type='image/png']"))

    let firstSpineData: Uint8Array
    const spine = await this.opf.getSpine()
    const mainfestItems = await this.opf.getManifestItems()
    const itemRefs = getElementsByTagName(spine, 'itemref', true)
    const itemRefLength = itemRefs.length
    for (let i = 0; i < itemRefLength; i++) {
      if (itemRefs[i].getAttribute('linear') == 'no') {
        continue
      }
      const manifestItem = mainfestItems.find((x) => x.id == (itemRefs[i].getAttribute('idref') ?? ''))
      if (!manifestItem) continue
      const path = this.getRelativePath(getFullUrl(this.opf.root + manifestItem.getAttribute('href')))
      firstSpineData = await this.getFileBytes(path)
      break
    }
    if (firstSpineData && firstSpineData.length > 0) {
      const content = convertUint8ArrayToString(firstSpineData)
      const virtualDocument = await getFormatDocumentAsync(content, true)
      const images = virtualDocument.querySelectorAll('img,image')
      if (images.length > 0) {
        for (let i = 0; i < images.length; i++) {
          const href = getFileName(images[i].getAttribute('src') ?? images[i].getAttribute('xlink:href'))
          const imageItem = imageItems.find((x) => x.getAttribute('href').endsWith(href))
          if (!imageItem) {
            continue
          }
          const imagePath = this.getRelativePath(getFullUrl(this.opf.root + imageItem.getAttribute('href')))
          const imageMediaType = imageItem.getAttribute('media-type')
          const imageData = await this.getFileBytes(imagePath)
          const blob = toBlob(imageData, { type: imageMediaType })
          const coverUrl = URL.createObjectURL(blob)
          try {
            const result = await getImageSize(coverUrl)
            if (result.width > 300 && result.height > 250) {
              return imageItem
            }
          } catch {
            //
          } finally {
            URL.revokeObjectURL(coverUrl)
          }
        }
      }
    }
    return null
  }

  private getRelativePath(url: URL) {
    return url.pathname.replace(/[\\]+/gi, '/').substring(1)
  }
}

export class EpubOpf {
  private opfDocument: Document
  private items: Element[]
  root: string

  constructor(
    public parser: EpubParser,
    public path: string,
  ) {
    let root = '/'
    const fullUrl = getFullUrl(path)
    const lastSlashPosition = fullUrl.pathname.lastIndexOf('/')
    if (lastSlashPosition > 0) {
      root = fullUrl.pathname.substring(0, lastSlashPosition + 1)
    }
    if (root.indexOf('/') == 0) root = root.substring(1)
    this.root = root
  }

  async getDocument(): Promise<Document> {
    if (!this.opfDocument) {
      const bytes = await this.parser.getFileBytes(this.path)
      const html = convertUint8ArrayToString(bytes)
      this.opfDocument = await getFormatDocumentAsync(html)
    }
    return this.opfDocument
  }

  async getManifestItems() {
    if (!this.items) {
      const document = await this.getDocument()
      this.items = Array.from(getElementsByTagName(document, 'item', true))
    }
    return this.items
  }

  async getSpine(): Promise<Element> {
    const opfDocument = await this.getDocument()
    return getElementsByTagName(opfDocument, 'spine', true)?.item(0)
  }

  async getEpubVersion(): Promise<string> {
    const mainfestItems = await this.getManifestItems()
    const epub3NavItem = mainfestItems.find((x) => x.getAttribute('properties') == 'nav')
    if (epub3NavItem) {
      return '3.0'
    }
    return '2.0'
  }
}

export class EpubNav {
  private metadatas: EpubNavMetadata[]

  constructor(
    public parser: EpubParser,
    public opf: EpubOpf,
  ) {}

  async getNavPointVersion(): Promise<string> {
    const mainfestItems = await this.opf.getManifestItems()
    const epub3NavItem = mainfestItems.find((x) => x.getAttribute('properties') == 'nav')
    if (epub3NavItem) {
      return '3.0'
    }
    return '2.0'
  }

  async getMetadatas(): Promise<EpubNavMetadata[]> {
    if (!this.metadatas) {
      this.metadatas = []
      const opfDocument = await this.opf.getDocument()
      const mainfestItems = await this.opf.getManifestItems()
      const spine = getElementsByTagName(opfDocument, 'spine', true)?.item(0)
      const navPointId = spine?.getAttribute('toc') ?? ''
      if (!isNullOrWhiteSpace(navPointId)) {
        const item = mainfestItems.find((x) => x.id == navPointId)
        if (item) {
          const metadata = new EpubNavMetadata()
          metadata.version = '2.0'
          const { path, pathWithoutFileName } = this.getNavFilePath(item)
          metadata.path = path
          metadata.pathWithoutFileName = pathWithoutFileName
          this.metadatas.push(metadata)
        }
      }
      const item = mainfestItems.find((x) => x.getAttribute('properties') == 'nav')
      if (item) {
        const metadata = new EpubNavMetadata()
        metadata.version = '3.0'
        const { path, pathWithoutFileName } = this.getNavFilePath(item)
        metadata.path = path
        metadata.pathWithoutFileName = pathWithoutFileName
        this.metadatas.push(metadata)
      }
    }
    return this.metadatas
  }

  private getNavFilePath(itemElement: Element) {
    let path = getFullUrl(this.opf.root + itemElement.getAttribute('href')).pathname
    if (path.indexOf('/') == 0) path = path.substring(1)

    let pathWithoutFileName = path
    const lastSlashPosition = pathWithoutFileName.lastIndexOf('/')
    if (lastSlashPosition > 0) {
      pathWithoutFileName = pathWithoutFileName.substring(0, lastSlashPosition + 1)
    } else {
      pathWithoutFileName = ''
    }
    if (pathWithoutFileName.indexOf('/') == 0) pathWithoutFileName = pathWithoutFileName.substring(1)
    return { path, pathWithoutFileName }
  }

  async getNav(): Promise<Nav> {
    try {
      const metadatas = await this.getMetadatas()
      if ((metadatas?.length ?? 0) == 0) return null
      const metadata = metadatas.find((x) => x.version == '2.0')
      let nav: Nav
      if (metadata?.path) {
        const bytes = await this.parser.getFileBytes(metadata.path)
        const html = convertUint8ArrayToString(bytes)
        const navPointDocument = await getFormatDocumentAsync(html)
        nav = await this.getEpub2Nav(navPointDocument, metadata.pathWithoutFileName)
      }
      const epub3Metadata = metadatas.find((x) => x.version == '3.0')
      if (epub3Metadata?.path && (nav?.navPoints?.length ?? 0) <= 2) {
        const nav3Bytes = await this.parser.getFileBytes(epub3Metadata.path)
        const nav3Html = convertUint8ArrayToString(nav3Bytes)
        const nav3PointDocument = await getFormatDocumentAsync(nav3Html)
        const nav3 = await this.getEpub3Nav(nav3PointDocument, epub3Metadata.pathWithoutFileName)
        if (nav3 && nav3.navPoints?.length > 0 && nav3.navPoints.length >= (nav?.navPoints?.length ?? 0)) {
          nav = nav3
        }
      }
      return nav
    } catch (e) {
      console.error('get nav error', e)
      return null
    }
  }

  private async getEpub3Nav(navPointDocument: Document, pathWithoutFileName: string): Promise<Nav> {
    const nav = new Nav()
    let navElements: Element[] = Array.from(getElementsByTagName(navPointDocument, 'nav', true))
    if (!navElements || navElements.length == 0) {
      navElements = Array.from(navPointDocument.querySelectorAll('nav'))
    }
    if (!navElements || navElements.length == 0) {
      return nav
    }
    let navPointElement = navElements.find((x) => x.getAttribute('epub:type') == 'toc')
    if (!navPointElement) {
      navPointElement = navElements[0]
    }

    const olElement = navPointElement.querySelector('ol')
    if (!olElement) return nav
    for (let i = 0; i < olElement.children.length; i++) {
      const liElement = olElement.children[i]
      const navPoint = this.getEpub3NavPoint(liElement, pathWithoutFileName)
      if (!nav.navPoints.find((x) => x.url == navPoint.url && x.title == navPoint.title)) {
        nav.navPoints.push(navPoint)
      }
    }
    return nav
  }

  private getEpub3NavPoint(li: Element, pathWithoutFileName: string) {
    const chidren = Array.from(li.children)
    let title = ''
    let url = ''
    const anchorElement = chidren.find((x) => x.localName.toLowerCase() == 'a')
    if (anchorElement) {
      title = anchorElement.textContent?.trim().replace(/[\x00-\x1f]/gi, '')
      const fullUrl = getFullUrl(pathWithoutFileName + anchorElement.getAttribute('href'))
      url = fullUrl.pathname + fullUrl.search + fullUrl.hash
      if (url.indexOf('/') == 0) url = url.substring(1)
    }
    const navPoint = new NavPoint(title, url)
    const olElement = chidren.find((x) => x.localName.toLowerCase() == 'ol')
    if (olElement) {
      const liElements = olElement.children
      for (let i = 0; i < liElements.length; i++) {
        const currentNavPoint = this.getEpub3NavPoint(liElements[i], pathWithoutFileName)
        if (!navPoint.children.find((x) => x.url == currentNavPoint.url && x.title == currentNavPoint.title)) {
          navPoint.children.push(currentNavPoint)
        }
      }
    }
    return navPoint
  }

  private async getEpub2Nav(navPointDocument: Document, pathWithoutFileName: string): Promise<Nav> {
    const nav = new Nav()
    let rootNavPointElement = getElementsByTagName(navPointDocument, 'navMap', true)?.[0]
    if (!rootNavPointElement) {
      rootNavPointElement = navPointDocument.querySelector('navMap')
    }
    for (let i = 0; i < rootNavPointElement.children.length; i++) {
      const navPointElement = rootNavPointElement.children[i]
      const navPoint = this.getEpub2NavPoint(navPointElement, pathWithoutFileName)
      if (!nav.navPoints.find((x) => x.url == navPoint.url && x.title == navPoint.title)) {
        nav.navPoints.push(navPoint)
      }
    }
    return nav
  }

  private getEpub2NavPoint(navPointElement: Element, pathWithoutFileName: string) {
    const chidren = Array.from(navPointElement.children)
    let title = ''
    let url = ''
    const navLabelElement = chidren.find((x) => x.localName.toLowerCase() == 'navlabel')
    if (navLabelElement) {
      title = navLabelElement.textContent?.trim().replace(/[\x00-\x1f]/gi, '')
    }
    const contentElement = chidren.find((x) => x.localName.toLowerCase() == 'content')
    if (contentElement) {
      const fullUrl = getFullUrl(pathWithoutFileName + contentElement.getAttribute('src'))
      url = fullUrl.pathname + fullUrl.search + fullUrl.hash
      if (url.indexOf('/') == 0) url = url.substring(1)
    }
    const navPoint = new NavPoint(title, url)
    const navPointElements = chidren.filter((x) => x.localName.toLowerCase() == 'navpoint')
    if (navPointElements.length > 0) {
      for (let i = 0; i < navPointElements.length; i++) {
        const currentNavPoint = this.getEpub2NavPoint(navPointElements[i], pathWithoutFileName)
        if (!navPoint.children.find((x) => x.url == currentNavPoint.url && x.title == currentNavPoint.title)) {
          navPoint.children.push(currentNavPoint)
        }
      }
    }
    return navPoint
  }
}

export class EpubNavMetadata {
  version: string
  path: string
  pathWithoutFileName: string
}
