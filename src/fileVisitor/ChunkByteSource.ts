import { assertByteRange, type IByteSource } from '@foxycape/core/kernal/io/IByteSource'
import { MemoryByteSource } from '@foxycape/core/kernal/io/MemoryByteSource'
import type { IFileVisitor } from './IFileVisitor'

/** Files smaller than this are read entirely. Larger files stay on ranged reads. */
export const VISITOR_FULL_READ_LIMIT_BYTES = 30 * 1024 * 1024

/** Bytes loaded through {@link IFileVisitor.readFileChunk}. */
export class ChunkByteSource implements IByteSource {
  constructor(
    readonly size: number,
    private readonly readFileChunk: (offset: number, fileLength: number) => Promise<Uint8Array>,
  ) {}

  async read(start: number, end: number): Promise<Uint8Array> {
    assertByteRange(start, end)
    if (start >= this.size || start === end) {
      return new Uint8Array(0)
    }
    const clampedEnd = Math.min(end, this.size)
    return this.readFileChunk(start, clampedEnd - start)
  }

  async close(): Promise<void> {}
}

/**
 * Local path as a byte source.
 * Files under `fullReadLimitBytes` are loaded with {@link IFileVisitor.readFile}.
 * Larger files use ranged reads. Returns undefined when the file is missing,
 * the full read is empty, or a large file cannot be range-read.
 */
export const openVisitorByteSource = async (
  url: string,
  visitor: IFileVisitor,
  fullReadLimitBytes = VISITOR_FULL_READ_LIMIT_BYTES,
): Promise<IByteSource | undefined> => {
  const size = await visitor.getFileLength(url)
  if (size <= 0) {
    return undefined
  }
  if (size < fullReadLimitBytes) {
    const blob = await visitor.readFile(url)
    if (!blob?.size) {
      return undefined
    }
    return new MemoryByteSource(await blob.arrayBuffer())
  }
  if (!visitor.readFileChunk) {
    return undefined
  }
  return new ChunkByteSource(size, (offset, fileLength) => visitor.readFileChunk!(url, offset, fileLength))
}
