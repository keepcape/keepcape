import { checkIsAbsoluteUrl } from '@foxycape/core/kernal/common/url'
import type { IByteSource } from '@foxycape/core/kernal/io/IByteSource'
import { MemoryByteSource } from '@foxycape/core/kernal/io/MemoryByteSource'
import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { openVisitorByteSource } from '@/fileVisitor/ChunkByteSource'
import { getHostContext, hasHostContext } from '@/hostContext'
import { WebFileUrlParser } from '@/reader/WebFileUrlParser'

/**
 * Desktop files stay on disk. Non-http strings are local paths or `file:` URLs
 * and must go through FileVisitor — never `new URL(path, viteBase)`.
 */
export class FileUrlParser extends WebFileUrlParser {
  protected override async fetchFromUrl(
    url: string,
    options?: FileUrlParserOptions,
  ): Promise<ArrayBuffer> {
    if (checkIsAbsoluteUrl(url, true)) {
      return super.fetchFromUrl(url, options)
    }
    return this.fetchFromVisitor(url, options)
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
    const remote = await this.tryFetchRemotePackage(options, url)
    if (remote) {
      return new MemoryByteSource(remote)
    }
    throw new Error('This file no longer exists.')
  }
}
