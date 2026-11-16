import { describe, expect, it, vi } from 'vitest'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { baiduRangeError, pullRemoteFile, RANGE_SLICE_BYTES } from '@/fileVisitor/rangedDownload'

const client = (
  getRange: IHttpClient['getRange'],
): IHttpClient =>
  ({
    getRange,
  }) as IHttpClient

describe('pullRemoteFile', () => {
  it('writes 48MB slices from the start of the file', async () => {
    const total = RANGE_SLICE_BYTES + 4
    const getRange = vi.fn(async (_url: string, range: { start: number; end: number }) => ({
      data: new Uint8Array(Math.min(range.end, total) - range.start).fill(7),
      status: 206,
      partial: true,
      totalSize: total,
    }))
    const writes: Array<{ offset: number; length: number }> = []
    const pulled = await pullRemoteFile({
      httpClient: client(getRange),
      url: 'https://cdn.example/book.epub',
      existingLength: 0,
      writeAt: async (offset, bytes) => {
        writes.push({ offset, length: bytes.byteLength })
      },
      onFullBody: async () => {
        throw new Error('full body')
      },
    })
    expect(pulled).toEqual({ mode: 'ranged', size: total })
    expect(writes).toEqual([
      { offset: 0, length: RANGE_SLICE_BYTES },
      { offset: RANGE_SLICE_BYTES, length: 4 },
    ])
  })

  it('continues from bytes already stored in the partial file', async () => {
    const total = 10
    const getRange = vi.fn(async (_url: string, range: { start: number; end: number }) => ({
      data: new Uint8Array(Math.min(range.end, total) - range.start).fill(7),
      status: 206,
      partial: true,
      totalSize: total,
    }))
    const writes: Array<{ offset: number; length: number }> = []
    const pulled = await pullRemoteFile({
      httpClient: client(getRange),
      url: 'https://cdn.example/book.epub',
      existingLength: 3,
      writeAt: async (offset, bytes) => {
        writes.push({ offset, length: bytes.byteLength })
      },
      onFullBody: async () => {
        throw new Error('full body')
      },
    })
    expect(pulled).toEqual({ mode: 'ranged', size: total })
    expect(writes).toEqual([{ offset: 3, length: 7 }])
    expect(getRange).toHaveBeenCalledWith(
      'https://cdn.example/book.epub',
      { start: 0, end: 1 },
      expect.any(Object),
    )
  })

  it('finishes a short partial body when Content-Range total is hidden', async () => {
    const body = new Uint8Array(104302).fill(9)
    const writes: Array<{ offset: number; length: number }> = []
    const pulled = await pullRemoteFile({
      httpClient: client(async (_url, range) => ({
        data: body.slice(0, Math.max(0, body.byteLength - range.start)),
        status: 206,
        partial: true,
      })),
      url: 'https://cdn.example/book.epub',
      existingLength: 0,
      writeAt: async (offset, bytes) => {
        writes.push({ offset, length: bytes.byteLength })
      },
      onFullBody: async () => {
        throw new Error('full body')
      },
    })
    expect(pulled).toEqual({ mode: 'ranged', size: body.byteLength })
    expect(writes).toEqual([{ offset: 0, length: body.byteLength }])
  })

  it('uses a 200 body when the server ignores Range', async () => {
    const body = new Uint8Array([1, 2, 3])
    const full: Uint8Array[] = []
    const pulled = await pullRemoteFile({
      httpClient: client(async () => ({ data: body, status: 200, partial: false })),
      url: 'https://cdn.example/book.epub',
      existingLength: 0,
      writeAt: async () => {
        throw new Error('slice')
      },
      onFullBody: async (bytes) => {
        full.push(bytes)
      },
    })
    expect(pulled).toEqual({ mode: 'full', size: 3 })
    expect(Array.from(full[0] ?? [])).toEqual([1, 2, 3])
  })

  it('reports bytes inside a slice and leaves the probe silent', async () => {
    const total = 10
    const getRange = vi.fn(
      async (
        _url: string,
        range: { start: number; end: number },
        options?: { downloadProgressCallback?: (contentLength: number, receivedLength: number, done: boolean) => void },
      ) => {
        const length = Math.min(range.end, total) - range.start
        options?.downloadProgressCallback?.(total, range.start + Math.min(1, length), false)
        return {
          data: new Uint8Array(length).fill(4),
          status: 206,
          partial: true,
          totalSize: total,
        }
      },
    )
    const updates: Array<[number, number, boolean]> = []
    const pulled = await pullRemoteFile({
      httpClient: client(getRange),
      url: 'https://cdn.example/book.epub',
      existingLength: 3,
      options: {
        fileDownloadingCallback: async (contentLength, receivedLength, done) => {
          updates.push([contentLength, receivedLength, done])
        },
      },
      writeAt: async () => undefined,
      onFullBody: async () => {
        throw new Error('full body')
      },
    })
    expect(pulled).toEqual({ mode: 'ranged', size: total })
    expect(getRange.mock.calls[0]?.[2]?.downloadProgressCallback).toBeUndefined()
    expect(updates).toContainEqual([10, 4, false])
    expect(updates.at(-1)).toEqual([10, 10, true])
  })

  it('sends the stored resource size as the range content length', async () => {
    const total = 20
    const getRange = vi.fn(async (_url: string, range: { start: number; end: number }) => ({
      data: new Uint8Array(Math.min(range.end, total) - range.start).fill(3),
      status: 206,
      partial: true,
      totalSize: 8,
    }))
    const writes: Array<{ offset: number; length: number }> = []
    const pulled = await pullRemoteFile({
      httpClient: client(getRange),
      url: 'https://cdn.example/book.epub',
      existingLength: 0,
      options: { fileSize: total },
      writeAt: async (offset, bytes) => {
        writes.push({ offset, length: bytes.byteLength })
      },
      onFullBody: async () => {
        throw new Error('full body')
      },
    })
    expect(pulled).toEqual({ mode: 'ranged', size: total })
    expect(writes).toEqual([
      { offset: 0, length: 20 },
    ])
    expect(getRange).toHaveBeenCalledWith(
      'https://cdn.example/book.epub',
      { start: 0, end: 20 },
      expect.objectContaining({ contentLength: total }),
    )
  })

  it('advances a native slice without writing its bytes again', async () => {
    const total = 40
    const writes: number[] = []
    const full: Uint8Array[] = []
    const getRange = vi.fn(async (_url: string, range: { start: number; end: number }) => ({
      data: new Uint8Array(0),
      status: 206,
      partial: true,
      totalSize: total,
      storedBytes: range.end - range.start,
    }))
    const pulled = await pullRemoteFile({
      httpClient: client(getRange),
      url: 'https://cdn.example/book.epub',
      appendPath: 'file:///cache/book.epub.part',
      existingLength: 0,
      options: { fileSize: total },
      writeAt: async (_offset, bytes) => {
        writes.push(bytes.byteLength)
      },
      onFullBody: async (bytes) => {
        full.push(bytes)
      },
    })
    expect(pulled).toEqual({ mode: 'ranged', size: total })
    expect(writes).toEqual([])
    expect(full).toEqual([])
    expect(getRange).toHaveBeenCalledWith(
      'https://cdn.example/book.epub',
      { start: 0, end: total },
      expect.objectContaining({ appendPath: 'file:///cache/book.epub.part' }),
    )
  })

  it('keeps a native full download in place', async () => {
    const full: Uint8Array[] = []
    const pulled = await pullRemoteFile({
      httpClient: client(async () => ({
        data: new Uint8Array(0),
        status: 200,
        partial: false,
        storedBytes: 80,
      })),
      url: 'https://cdn.example/book.epub',
      appendPath: 'file:///cache/book.epub.part',
      existingLength: 0,
      writeAt: async () => {
        throw new Error('slice')
      },
      onFullBody: async (bytes) => {
        full.push(bytes)
      },
    })
    expect(pulled).toEqual({ mode: 'full', size: 80 })
    expect(full).toEqual([])
  })

  it('reads a Baidu errno from a short JSON body', () => {
    const data = new TextEncoder().encode('{"errno":31326,"show_msg":"anti hotlinking"}')
    expect(baiduRangeError(data)?.message).toBe('Baidu Netdisk error 31326: anti hotlinking')
    expect(baiduRangeError(new Uint8Array([1, 2, 3]))).toBeUndefined()
  })
})
