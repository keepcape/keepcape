import { toBlob } from '@foxycape/core/kernal/common/buffer'
import { convertStringToUint8Array } from '@foxycape/core/kernal/common/encoding'
import { getMimetype } from '@foxycape/core/kernal/common/mimetypes'
import { checkIsAbsoluteUrl, checkIsBlobUrl, getParameterValue } from '@foxycape/core/kernal/common/url'
import { fillMetadata, Metadata, Nav, NavPoint, SpineFile } from '@foxycape/core/kernal'
import type { FileUrlParserOptions, UrlParseResult } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { HtmlFileParser } from '@foxycape/core/mediaTypes/html/fileParser/HtmlFileParser'
import { HtmlOptions } from '@foxycape/core/mediaTypes/html/HtmlOptions'
import { FB2_BINARY_PREFIX, makeFB2, type Fb2Book } from '../fb2.js'

const htmlBlockTags = new HtmlOptions().htmlBlockTags
const blockTagBreaks = new RegExp(
  '</(' + htmlBlockTags.join('|') + ')>\\s*?<(' + htmlBlockTags.join('|') + ')',
  'gi',
)

export class Fb2FileParser extends HtmlFileParser {
  private book: Fb2Book
  private sections = new Map<string, string>()
  private currentNav: Nav
  private currentSpineFiles: SpineFile[]

  protected override async parseUrl(url: unknown, options: FileUrlParserOptions): Promise<UrlParseResult> {
    const result = await super.parseUrl(url, options)
    result.spineFiles = []
    return result
  }

  override async load(): Promise<void> {
    const result = await this.parseUrl(this.url, { requireMaterializedFile: true })
    if (!result.isMultiFiles && result.data) {
      this.book = await makeFB2(new Blob([result.data]))
      if (!result.metadata) {
        result.metadata = fillMetadata(new Metadata(), {
          ...this.book.metadata,
          size: result.data.byteLength,
        })
        result.metadata.extension = this.extension
      }
    }
    await this.initializeDatas(result)
  }

  override async getNav(): Promise<Nav> {
    if (!this.currentNav) {
      this.currentNav = new Nav()
      this.currentNav.navPoints = this.getBookNavPoints(this.book?.toc)
    }
    return this.currentNav
  }

  override async getSpineFiles(): Promise<SpineFile[]> {
    if (!this.currentSpineFiles) {
      const spineFiles: SpineFile[] = []
      const sections = this.book?.sections ?? []
      for (let index = 0; index < sections.length; index++) {
        const section = sections[index]
        if (section.linear == 'no') {
          continue
        }
        const url = `${index}.html`
        this.sections.set(url, String(index))
        const spineFile = new SpineFile(undefined, url, '.html')
        spineFile.linear = section.linear ?? 'yes'
        spineFile.symbolCount = Math.max(section.size ?? 0, 1)
        spineFiles.push(spineFile)
      }
      const totalSymbolCount = spineFiles.reduce((sum, file) => sum + (file.symbolCount ?? 1), 0) || 1
      for (const spineFile of spineFiles) {
        spineFile.ratio = (spineFile.symbolCount ?? 1) / totalSymbolCount
        spineFile.charRatio = spineFile.ratio
      }
      this.currentSpineFiles = spineFiles
      await this.measureFilePercentage(this.currentSpineFiles, false)
    }
    return this.currentSpineFiles
  }

  private getBookNavPoints = (toc?: { label: string; href: string; subitems: unknown[] | null }[]) => {
    const navPoints: NavPoint[] = []
    if (!toc?.length) {
      return navPoints
    }
    for (const item of toc) {
      const navPoint = new NavPoint(item.label, item.href)
      navPoint.children.push(
        ...this.getBookNavPoints(item.subitems as { label: string; href: string; subitems: unknown[] | null }[]),
      )
      navPoints.push(navPoint)
    }
    return navPoints
  }

  override async getCover(_width: number, _height: number): Promise<Blob> {
    return this.book?.getCover() ?? null
  }

  private resolveMimetype(key: string) {
    let mimetype = ''
    try {
      mimetype = getParameterValue(key, 'mime')
    } catch {
      //
    }
    if (!mimetype) {
      mimetype = getMimetype(key)
    }
    if (!mimetype) {
      mimetype = 'application/octet-stream'
    }
    return mimetype.replace(/ /g, '+')
  }

  private resolveBinaryId = (key: string, parentUrl?: string) => {
    const candidates = parentUrl ? [key, this.buildUrl(key, parentUrl)] : [key]
    for (const candidate of candidates) {
      const normalized = candidate.replace(/^\/+/, '')
      const prefixAt = normalized.toLowerCase().indexOf(FB2_BINARY_PREFIX)
      if (prefixAt >= 0) {
        return decodeURIComponent(normalized.slice(prefixAt + FB2_BINARY_PREFIX.length))
      }
    }
    return ''
  }

  protected override async getFileBlob(key: string, parentUrl?: string): Promise<Blob> {
    const { data, type } = await this.getFileBytes(key, parentUrl)
    return toBlob(data, { type })
  }

  protected override async getFileBytes(
    key: string,
    parentUrl?: string,
  ): Promise<{ data: Uint8Array; type: string }> {
    if (checkIsAbsoluteUrl(key) || checkIsBlobUrl(key)) {
      const data = await this.httpClient.get(key, { responseType: 'arraybuffer', timeout: 600000 })
      return { data: new Uint8Array(data), type: this.resolveMimetype(key) }
    }

    const binaryId = this.resolveBinaryId(key, parentUrl)
    if (binaryId) {
      const binary = this.book?.getBinary(binaryId)
      if (!binary) {
        return { data: new Uint8Array(), type: 'application/octet-stream' }
      }
      return { data: binary.bytes, type: binary.type }
    }

    const sectionKey = this.sections.has(key) ? key : this.buildUrl(key, parentUrl)
    if (this.sections.has(sectionKey)) {
      const index = this.sections.get(sectionKey)
      const section = this.book?.sections[parseInt(index, 10)]
      if (!section) {
        return { data: new Uint8Array(), type: 'application/xhtml+xml' }
      }
      const html = (section.getHtml() ?? '').replace(blockTagBreaks, '</$1>\r\n<$2')
      return { data: convertStringToUint8Array(html), type: 'application/xhtml+xml' }
    }

    return { data: new Uint8Array(), type: this.resolveMimetype(key) }
  }

  override async dispose(): Promise<void> {
    await super.dispose()
    this.currentSpineFiles?.splice(0)
    this.currentNav = null
    this.sections?.clear()
    this.book?.destroy()
  }
}
