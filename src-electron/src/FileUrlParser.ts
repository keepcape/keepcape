import { checkIsAbsoluteUrl } from '@foxycape/core/kernal/common/url'
import type { IByteSource } from '@foxycape/core/kernal/io/IByteSource'
import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { openVisitorByteSource } from '@/fileVisitor/ChunkByteSource'
import { getHostContext, hasHostContext } from '@/hostContext'
import { WebFileUrlParser } from '@/reader/WebFileUrlParser'

/**
 * Desktop files stay on disk. Non-http strings are local paths or `file:` URLs
 * and must go through FileVisitor — never `new URL(path, viteBase)`.
 */
export class FileUrlParser extends WebFileUrlParser {
  protected override async getDataFromStringUrl(
    url: string,
    options?: FileUrlParserOptions,
  ): Promise<ArrayBuffer> {
    if (checkIsAbsoluteUrl(url, true)) {
      return super.getDataFromNetworkUrl(url, options)
    }
    return this.readThroughVisitor(url, options)
  }

  protected override async getDataFromNetworkUrl(
    url: string,
    options?: FileUrlParserOptions,
  ): Promise<ArrayBuffer> {
    if (checkIsAbsoluteUrl(url, true)) {
      return super.getDataFromNetworkUrl(url, options)
    }
    return this.readThroughVisitor(url, options)
  }

  protected override async createByteSourceFromString(
    url: string,
    options?: FileUrlParserOptions,
  ): Promise<IByteSource> {
    if (checkIsAbsoluteUrl(url, true) || !hasHostContext()) {
      return super.createByteSourceFromString(url, options)
    }
    const source = await openVisitorByteSource(url, getHostContext().fileVisitor)
    if (source) {
      return source
    }
    return super.createByteSourceFromString(url, options)
  }
}
