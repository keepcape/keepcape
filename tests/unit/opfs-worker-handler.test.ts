import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  handleOpfsWorkerMessage,
  resetOpfsWorkerRoot,
  sliceStoredFile,
} from '@/fileVisitor/opfsWorkerHandler'

const messages: Record<string, unknown>[] = []
const originalPostMessage = self.postMessage.bind(self)

const installPostMessage = () => {
  self.postMessage = ((message: unknown) => {
    messages.push(message as Record<string, unknown>)
  }) as typeof self.postMessage
}

describe('sliceStoredFile', () => {
  it('returns only the requested offset and length', async () => {
    const file = new File([Uint8Array.of(1, 2, 3, 4, 5)], 'book.epub')
    const bytes = new Uint8Array(await sliceStoredFile(file, 1, 2))
    expect(Array.from(bytes)).toEqual([2, 3])
  })

  it('rejects a range that is not a byte offset', async () => {
    const file = new File([Uint8Array.of(1)], 'book.epub')
    await expect(sliceStoredFile(file, -1, 1)).rejects.toThrow('offset and length are required')
    await expect(sliceStoredFile(file, 1.5, 1)).rejects.toThrow('offset and length are required')
  })
})

describe('handleOpfsWorkerMessage', () => {
  afterEach(() => {
    self.postMessage = originalPostMessage
    resetOpfsWorkerRoot()
    messages.length = 0
    vi.restoreAllMocks()
  })

  const installFile = (bytes: Uint8Array) => {
    const file = new File([bytes], 'book.epub', { type: 'application/epub+zip' })
    const readBytes = vi.spyOn(file, 'arrayBuffer')
    const root = {
      getDirectoryHandle: async () => root,
      getFileHandle: async (name: string) => {
        if (name !== 'book.epub') {
          throw new Error('missing')
        }
        return { getFile: async () => file }
      },
    }
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { getDirectory: async () => root },
    })
    resetOpfsWorkerRoot()
    installPostMessage()
    return { file, readBytes }
  }

  it('returns the file size without reading its bytes', async () => {
    const { readBytes } = installFile(Uint8Array.of(9, 8, 7, 6))
    await handleOpfsWorkerMessage({
      eventId: 'size',
      action: 'getFileSize',
      filePath: 'keepcape/books/book.epub',
    })
    expect(messages[0]).toMatchObject({ state: 'SUCCESS', action: 'getFileSize', size: 4 })
    expect(readBytes).not.toHaveBeenCalled()
  })

  it('checks existence without reading file bytes', async () => {
    const { readBytes } = installFile(Uint8Array.of(1, 2))
    await handleOpfsWorkerMessage({
      eventId: 'exists',
      action: 'fileExists',
      filePath: 'keepcape/books/book.epub',
    })
    expect(messages[0]).toMatchObject({ state: 'SUCCESS', exists: true })
    expect(readBytes).not.toHaveBeenCalled()
  })

  it('posts only the requested slice', async () => {
    const { readBytes } = installFile(Uint8Array.of(9, 8, 7, 6))
    await handleOpfsWorkerMessage({
      eventId: 'chunk',
      action: 'readFileChunk',
      filePath: 'keepcape/books/book.epub',
      offset: 1,
      length: 2,
    })
    expect(messages[0]?.state).toBe('SUCCESS')
    expect(Array.from(new Uint8Array(messages[0]?.data as ArrayBuffer))).toEqual([8, 7])
    expect(readBytes).not.toHaveBeenCalled()
  })
})
