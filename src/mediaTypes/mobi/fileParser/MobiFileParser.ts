import { toBlob } from '@foxycape/core/kernal/common/buffer'
import { convertStringToUint8Array } from '@foxycape/core/kernal/common/encoding'
import { getMimetype } from '@foxycape/core/kernal/common/mimetypes'
import { getExtension } from '@foxycape/core/kernal/common/path'
import { startsWithAny } from '@foxycape/core/kernal/common/text'
import { checkIsAbsoluteUrl, checkIsBlobUrl, checkIsHttpUrl, getParameterValue } from '@foxycape/core/kernal/common/url'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import { FilePackage, fillMetadata, Metadata, Nav, NavPoint, SpineFile } from '@foxycape/core/kernal'
import type { FileUrlParserOptions, UrlParseResult } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { HtmlFileParser } from '@foxycape/core/mediaTypes/html/fileParser/HtmlFileParser'
import { HtmlOptions } from '@foxycape/core/mediaTypes/html/HtmlOptions'
import { getHostContext, hasHostContext } from '@/hostContext'
import type { MobiBook, MobiTocItem } from '../mobi.js'

const htmlBlockTags = new HtmlOptions().htmlBlockTags
const blockTagBreaks = new RegExp(
  '</(' + htmlBlockTags.join('|') + ')>\\s*?<(' + htmlBlockTags.join('|') + ')',
  'gi',
)

export class MobiFileParser extends HtmlFileParser {
  private book: MobiBook | undefined
  private sections = new Map<string, string>()
  private currentNav: Nav
  private currentSpineFiles: SpineFile[]

  protected override async parseUrl(url: unknown, options: FileUrlParserOptions): Promise<UrlParseResult> {
    const result = await super.parseUrl(url, options)
    result.spineFiles = []
    return result
  }

  /**
   * A saved handle or OPFS file is already on disk. Remote and native paths
   * have no browser File, so those still read once.
   */
  private async resolveOpenedFile(source: unknown): Promise<Blob | undefined> {
    if (typeof Blob !== 'undefined' && source instanceof Blob) {
      return source
    }
    if (typeof FileSystemFileHandle !== 'undefined' && source instanceof FileSystemFileHandle) {
      return source.getFile()
    }
    if (typeof source !== 'string' || checkIsHttpUrl(source) || !hasHostContext()) {
      return undefined
    }
    const blob = await getHostContext().fileVisitor.readFile(source)
    return blob?.size ? blob : undefined
  }

  override async load(): Promise<void> {
    const packaged = this.url instanceof FilePackage ? this.url : undefined
    const source = packaged?.fileUrl ?? this.url
    let opened = await this.resolveOpenedFile(source)
    const result = await this.parseUrl(opened ?? this.url, {
      requireMaterializedFile: !opened,
    })
    if (packaged?.metadata && !result.metadata) {
      result.metadata = packaged.metadata
    }
    if (packaged?.nav && !result.nav) {
      result.nav = packaged.nav
    }
    if (!opened && result.data?.byteLength) {
      const currentExtension = result.mainUrl
        ? getExtension(result.mainUrl, true) || this.extension
        : this.extension || '.mobi'
      opened = new File([result.data], `${getRandomId(true)}${currentExtension}`)
    }

    if (!result.isMultiFiles && opened && opened.size > 0) {
      const [{ MOBI }, fflate] = await Promise.all([
        import('../mobi.js'),
        import('../fflate.js'),
      ])
      const mobi = new MOBI({ unzlib: fflate.unzlibSync })
      this.book = await mobi.open(opened)
      if (!result.metadata) {
        result.metadata = fillMetadata(new Metadata(), {
          ...this.book.metadata,
          size: opened.size,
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

  private getBookNavPoints = (toc?: MobiTocItem[] | null) => {
    const navPoints: NavPoint[] = []
    if (!toc?.length) {
      return navPoints
    }
    for (const item of toc) {
      const navPoint = new NavPoint(item.label, item.href)
      navPoint.children.push(...this.getBookNavPoints(item.subitems))
      navPoints.push(navPoint)
    }
    return navPoints
  }

  override async getCover(_width: number, _height: number): Promise<Blob> {
    const blob = await this.book?.getCover()
    return blob ?? null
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

  private resolvePrefixedKey = (key: string, parentUrl: string | undefined, prefixes: string[]) => {
    const candidates = parentUrl ? [key, this.buildUrl(key, parentUrl)] : [key]
    for (const candidate of candidates) {
      const normalized = candidate.replace(/^\/+/, '')
      const lower = normalized.toLowerCase()
      for (const prefix of prefixes) {
        const at = lower.indexOf(prefix)
        if (at >= 0) {
          return normalized.slice(at)
        }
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

    const recindexKey = this.resolvePrefixedKey(key, parentUrl, ['recindex-'])
    if (recindexKey) {
      const buffer = await this.book?.mobi?.loadResource(parseInt(recindexKey.replace('recindex-', ''), 10) - 1)
      const data = !buffer
        ? new Uint8Array()
        : buffer instanceof Uint8Array
          ? buffer
          : new Uint8Array(buffer)
      return { data, type: this.resolveMimetype(recindexKey) }
    }

    const kindleKey = this.resolvePrefixedKey(key, parentUrl, ['kindle-', 'kindle:'])
    if (kindleKey || startsWithAny(key, true, 'kindle-', 'kindle:')) {
      const kindleSrc = (kindleKey || key).replace(/-/g, ':')
      if (this.book?.loadResourceBytes) {
        const result = await this.book.loadResourceBytes(kindleSrc)
        const data = result.data instanceof Uint8Array ? result.data : new Uint8Array(result.data ?? [])
        return { data, type: result.type || this.resolveMimetype(kindleKey || key) }
      }
      if (this.book?.loadResourceBlob) {
        const [blob] = await this.book.loadResourceBlob(kindleSrc)
        return { data: new Uint8Array(await blob.arrayBuffer()), type: blob.type || this.resolveMimetype(kindleKey || key) }
      }
    }

    const sectionKey = this.sections.has(key) ? key : this.buildUrl(key, parentUrl)
    if (this.sections.has(sectionKey)) {
      const index = this.sections.get(sectionKey)
      const section = this.book?.sections[parseInt(index, 10)]
      if (!section?.getHtml) {
        return { data: new Uint8Array(), type: 'text/html' }
      }
      const html = ((await section.getHtml()) ?? '').replace(blockTagBreaks, '</$1>\r\n<$2')
      return { data: convertStringToUint8Array(html), type: 'text/html' }
    }

    return { data: new Uint8Array(), type: this.resolveMimetype(key) }
  }

  override async dispose(): Promise<void> {
    await super.dispose()
    this.currentSpineFiles?.splice(0)
    this.currentNav = null
    this.sections?.clear()
    this.book?.destroy()
    this.book = undefined
  }
}
