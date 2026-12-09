import { checkIsAbsoluteUrl } from '@foxycape/core/kernal/common/url'
import type { IByteSource } from '@foxycape/core/kernal/io/IByteSource'
import { MemoryByteSource } from '@foxycape/core/kernal/io/MemoryByteSource'
import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { openVisitorByteSource } from '@/fileVisitor/ChunkByteSource'
import { WebFileUrlParser } from '@/reader/WebFileUrlParser'

export const toArrayBuffer = (buffer: Uint8Array): ArrayBuffer => {
  if (buffer.byteOffset === 0 && buffer.byteLength === buffer.buffer.byteLength) {
    return buffer.buffer as ArrayBuffer
  }
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer
}

/**
 * Native files stay on device. Non-http strings are `content://` / `file:` / cache
 * paths and must go through FileVisitor — never `new URL(path, viteBase)`.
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

  protected override async fetchFromVisitor(url: string, options?: FileUrlParserOptions) {
    if (!this.fileVisitor) {
      throw new Error('file not exists')
    }
    const visitor = this.fileVisitor
    const fileLength = await visitor.getFileLength(url)
    if (fileLength <= 0) {
      const remote = await this.tryFetchRemotePackage(options, url)
      if (remote) {
        return remote
      }
      throw new Error('file not exists')
    }
    if (visitor.readFileChunk) {
      const buffer = await visitor.readFileChunk(url, 0, fileLength)
      if (!buffer.byteLength) {
        throw new Error('file not exists')
      }
      options?.fileDownloadingCallback?.(buffer.byteLength, buffer.byteLength, true)
      return toArrayBuffer(buffer)
    }
    return super.fetchFromVisitor(url, options)
  }

  protected override async createByteSourceFromString(
    url: string,
    options?: FileUrlParserOptions,
  ): Promise<IByteSource> {
    if (checkIsAbsoluteUrl(url, true) || !this.fileVisitor) {
      return super.createByteSourceFromString(url, options)
    }
    const source = await openVisitorByteSource(url, this.fileVisitor)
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
