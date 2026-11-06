import { describe, expect, it, vi } from 'vitest'
import { MemoryByteSource } from '@foxycape/core/kernal/io/MemoryByteSource'
import type { IFileVisitor } from '@/fileVisitor/IFileVisitor'
import {
  ChunkByteSource,
  openVisitorByteSource,
  VISITOR_FULL_READ_LIMIT_BYTES,
} from '@/fileVisitor/ChunkByteSource'

const visitor = (partial: Partial<IFileVisitor>) => partial as IFileVisitor

describe('openVisitorByteSource', () => {
  it('defaults the full-read limit to 30MB', () => {
    expect(VISITOR_FULL_READ_LIMIT_BYTES).toBe(30 * 1024 * 1024)
  })

  it('reads a file under the limit into memory', async () => {
    const payload = new Uint8Array([1, 2, 3, 4])
    const readFile = vi.fn(async () => new Blob([payload]))
    const readFileChunk = vi.fn()
    const source = await openVisitorByteSource(
      'book.epub',
      visitor({
        getFileLength: async () => payload.byteLength,
        readFile,
        readFileChunk,
      }),
    )

    expect(source).toBeInstanceOf(MemoryByteSource)
    expect(Array.from((await source?.read(1, 3)) ?? [])).toEqual([2, 3])
    expect(readFile).toHaveBeenCalledWith('book.epub')
    expect(readFileChunk).not.toHaveBeenCalled()
  })

  it('range-reads a file at the overridden limit', async () => {
    const payload = new Uint8Array([1, 2, 3, 4])
    const readFile = vi.fn()
    const readFileChunk = vi.fn(async (_file: string, offset: number, fileLength: number) =>
      payload.subarray(offset, offset + fileLength),
    )
    const source = await openVisitorByteSource(
      'book.epub',
      visitor({
        getFileLength: async () => payload.byteLength,
        readFile,
        readFileChunk,
      }),
      payload.byteLength,
    )

    expect(source).toBeInstanceOf(ChunkByteSource)
    expect(Array.from((await source?.read(1, 3)) ?? [])).toEqual([2, 3])
    expect(readFileChunk).toHaveBeenCalledWith('book.epub', 1, 2)
    expect(readFile).not.toHaveBeenCalled()
  })

  it('returns undefined when a small file reads empty', async () => {
    const readFileChunk = vi.fn()
    const source = await openVisitorByteSource(
      'book.epub',
      visitor({
        getFileLength: async () => 4,
        readFile: async () => new Blob(),
        readFileChunk,
      }),
    )

    expect(source).toBeUndefined()
    expect(readFileChunk).not.toHaveBeenCalled()
  })
})
