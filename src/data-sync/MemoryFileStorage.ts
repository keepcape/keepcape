import type { IFileStorage } from './IFileStorage'

const encoder = new TextEncoder()

export class MemoryFileStorage implements IFileStorage {
  private readonly files = new Map<string, Uint8Array>()

  hasFile = async (path: string) => this.files.has(path)

  downloadFile = async (path: string) => {
    const bytes = this.files.get(path)
    if (!bytes) {
      return undefined
    }
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes)
        controller.close()
      },
    })
  }

  uploadFile = async (path: string, body: ReadableStream<Uint8Array>, _size: number) => {
    const reader = body.getReader()
    const chunks: Uint8Array[] = []
    let length = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      if (value) {
        chunks.push(value)
        length += value.byteLength
      }
    }
    const bytes = new Uint8Array(length)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.byteLength
    }
    this.files.set(path, bytes)
  }

  deleteFile = async (path: string) => {
    this.files.delete(path)
  }

  readText = async (path: string) => {
    const bytes = this.files.get(path)
    return bytes ? new TextDecoder().decode(bytes) : undefined
  }

  writeText = async (path: string, text: string) => {
    this.files.set(path, encoder.encode(text))
  }
}
