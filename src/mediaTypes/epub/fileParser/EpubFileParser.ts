import { removeAll } from '@foxycape/core/kernal/common/array'
import { toBlob } from '@foxycape/core/kernal/common/buffer'
import { getMimetype } from '@foxycape/core/kernal/common/mimetypes'
import { getExtension } from '@foxycape/core/kernal/common/path'
import { startsWithAny } from '@foxycape/core/kernal/common/text'
import { checkIsAbsoluteUrl, combineUrlSegments, getFullUrl } from '@foxycape/core/kernal/common/url'
import { getElementsByTagName } from '@foxycape/core/kernal/html/finder'
import {
  DecryptFile,
  DecryptParentFile,
  FilePackage,
  Nav,
  SpineFile,
  type FileByteRange,
  type IFileDecrypter,
} from '@foxycape/core/kernal'
import type { IByteSource } from '@foxycape/core/kernal/io/IByteSource'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IFileProvider } from '@foxycape/core/kernal/services/file/IFileProvider'
import type {
  FileUrlParserOptions,
  IFileUrlParser,
  UrlParseResult,
} from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { IHtmlContentNormalizer } from '@foxycape/core/mediaTypes/html/IHtmlContentNormalizer'
import type { IHtmlSymbolMeasure } from '@foxycape/core/mediaTypes/html/IHtmlSymbolMeasure'
import { BaseFileParser } from '@foxycape/core/mediaTypes/base/fileParser/BaseFileParser'
import type { HtmlFileParserOptions } from '@foxycape/core/mediaTypes/html/fileParser/IHtmlFileParser'
import { HtmlFileParser } from '@foxycape/core/mediaTypes/html/fileParser/HtmlFileParser'
import { EpubParser } from './EpubParser'

export class EpubFileParser extends HtmlFileParser {
  private parser: EpubParser
  private byteSource: IByteSource | undefined
  private base = ''
  private currentSpineFiles: SpineFile[]
  private currentNav: Nav

  constructor(
    fileDecrypter: IFileDecrypter,
    fileProvider: IFileProvider,
    fileUrlParser: IFileUrlParser,
    httpClient: IHttpClient,
    url: any,
    extension: string,
    options: HtmlFileParserOptions,
    contentNormalizer?: IHtmlContentNormalizer,
    symbolMeasure?: IHtmlSymbolMeasure,
  ) {
    super(
      fileDecrypter,
      fileProvider,
      fileUrlParser,
      httpClient,
      url,
      extension,
      options,
      contentNormalizer,
      symbolMeasure,
    )
  }

  async getCover(_width: number, _height: number): Promise<Blob> {
    const cover = await this.parser.getCover(true)
    if (!cover) {
      return null
    }
    try {
      return toBlob(cover.data, { type: cover.mediaType })
    } catch (e) {
      console.error(e)
      return new Blob()
    }
  }

  protected override async parseUrl(url: any, options: FileUrlParserOptions): Promise<UrlParseResult> {
    const parseBase = (
      BaseFileParser.prototype as unknown as {
        parseUrl: (this: EpubFileParser, url: any, options: FileUrlParserOptions) => Promise<UrlParseResult>
      }
    ).parseUrl
    const result = await parseBase.call(this, url, options)
    // The package bytes are not a chapter document; spine files come from OPF after unzip.
    result.spineFiles = []
    return result
  }

  override async load(): Promise<void> {
    const result = await this.parseUrl(this.url, { requireMaterializedFile: false })
    this.base = ''
    if (!result.isMultiFiles && result.byteSource) {
      this.byteSource = result.byteSource
      this.parser = new EpubParser(result.byteSource)
      try {
        await this.parser.load()
        result.data = undefined
        if (!result.metadata) {
          result.metadata = await this.parser.getMetadata()
        }
      } catch (error) {
        await this.parser.dispose()
        this.parser = undefined
        this.byteSource = undefined
        throw error
      }
    }
    await this.initializeDatas(result)
  }

  override async getEntryFile(): Promise<SpineFile> {
    const spineFiles = await this.getSpineFiles()
    return spineFiles?.[0] ?? new SpineFile(undefined, undefined, '')
  }

  override async getSpineFiles(): Promise<SpineFile[]> {
    if (!this.currentSpineFiles) {
      const spineFiles = (await this.buildSpineFiles()) ?? []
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

  override async getNav(): Promise<Nav> {
    if (!this.currentNav) {
      this.currentNav = (await this.parser.nav.getNav()) ?? new Nav()
    }
    return this.currentNav
  }

  protected override async getFileBlob(key: string, parentUrl?: string): Promise<Blob> {
    const { data, type } = await this.getFileBytes(key, parentUrl)
    return toBlob(data, { type })
  }

  protected override async getFileBytes(
    key: string,
    parentUrl?: string,
    range?: FileByteRange,
  ): Promise<{ data: Uint8Array; type: string }> {
    let bytes: Uint8Array
    let fullKey = this.buildUrl(key, parentUrl)
    // A ciphertext prefix does not decrypt, so an encrypted entry is read whole and sliced after decrypt.
    const entryRange = this.fileDecrypter ? undefined : range
    if (checkIsAbsoluteUrl(key)) {
      const data = await this.httpClient.get(key, { responseType: 'arraybuffer', timeout: 600000 })
      bytes = new Uint8Array(data)
    } else {
      bytes = await this.parser.getFileBytes(fullKey, entryRange)
      if (bytes.length == 0) {
        if (startsWithAny(this.base, true, 'http://', 'https://')) {
          const thisFileUrl = combineUrlSegments(this.base, key)
          const data = await this.httpClient.get(thisFileUrl, {
            responseType: 'arraybuffer',
            timeout: 60000,
          })
          bytes = new Uint8Array(data)
        } else {
          bytes = await this.parser.getFileBytes(key, entryRange)
        }
      }
      if (bytes.length == 0) {
        bytes = new Uint8Array()
      }
    }

    if (this.fileDecrypter && bytes.length > 0) {
      const extension = getExtension(key) || '.no'
      const callbackFile = new DecryptFile(extension, bytes, key)
      callbackFile.parent = new DecryptParentFile(this.extension, this.url)
      callbackFile.key = this.url instanceof FilePackage ? this.url.customKey : ''
      bytes = await this.fileDecrypter.decrypt(callbackFile)
    }
    return { data: bytes, type: getMimetype(key) }
  }

  private async buildSpineFiles() {
    const spineFiles: SpineFile[] = []
    const spine = await this.parser.opf.getSpine()
    const mainfestItems = await this.parser.opf.getManifestItems()
    const itemRefs = getElementsByTagName(spine, 'itemref', true)
    const itemRefLength = itemRefs.length
    for (let i = 0; i < itemRefLength; i++) {
      const linear = itemRefs[i].getAttribute('linear')
      if (linear == 'no') {
        continue
      }
      const manifestItem = mainfestItems.find((x) => x.id == (itemRefs[i].getAttribute('idref') ?? ''))
      if (!manifestItem) continue
      const path = this.getRelativePath(getFullUrl(this.parser.opf.root + manifestItem.getAttribute('href')))
      spineFiles.push(this.createSpineFile(path, linear))
    }
    const linearNoFiles: SpineFile[] = []
    for (let i = 0; i < itemRefLength; i++) {
      const linear = itemRefs[i].getAttribute('linear')
      if (linear != 'no') {
        continue
      }
      const manifestItem = mainfestItems.find((x) => x.id == (itemRefs[i].getAttribute('idref') ?? ''))
      if (!manifestItem) continue
      const path = this.getRelativePath(getFullUrl(this.parser.opf.root + manifestItem.getAttribute('href')))
      linearNoFiles.push(this.createSpineFile(path, linear))
    }
    if (linearNoFiles.length > 0) {
      removeAll(spineFiles, (x) => linearNoFiles.includes(x))
      spineFiles.push(...linearNoFiles)
    }
    return spineFiles
  }

  private createSpineFile(path: string, linear: string | null): SpineFile {
    const spineFile = new SpineFile(undefined, path, getExtension(path))
    spineFile.linear = linear ?? undefined
    spineFile.symbolCount = Math.max(this.parser.getUncompressedSize(path), 1)
    return spineFile
  }

  private getRelativePath(url: URL) {
    return url.pathname.replace(/[\\]+/gi, '/').substring(1)
  }

  override async dispose(): Promise<void> {
    await super.dispose()
    await this.parser?.dispose()
    this.byteSource = undefined
    this.currentSpineFiles?.splice(0)
    this.currentNav = null
  }
}
