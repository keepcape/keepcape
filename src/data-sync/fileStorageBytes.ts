import { JsonConvert } from '@foxycape/core/kernal'
import type { IFileStorage } from './sync-source'

const bytesFromStream = async (stream: ReadableStream<Uint8Array>) => {
  const buffer = await new Response(stream).arrayBuffer()
  return new Uint8Array(buffer)
}

const streamFromBytes = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })

export const readStorageText = async (files: IFileStorage, path: string) => {
  const stream = await files.downloadFile(path)
  if (!stream) {
    return undefined
  }
  return new TextDecoder().decode(await bytesFromStream(stream))
}

/** Parsed record JSON. Missing or corrupt bodies are undefined; transfer errors throw. */
export const readStorageJson = async (files: IFileStorage, path: string): Promise<unknown> => {
  const text = await readStorageText(files, path)
  if (!text) {
    return undefined
  }
  try {
    return JsonConvert.parse(text) ?? undefined
  } catch {
    return undefined
  }
}

export const writeStorageText = async (files: IFileStorage, path: string, text: string) => {
  const bytes = new TextEncoder().encode(text)
  await files.uploadFile(path, streamFromBytes(bytes), bytes.byteLength)
}

export const readStorageBytes = async (files: IFileStorage, path: string) => {
  const stream = await files.downloadFile(path)
  return stream ? bytesFromStream(stream) : undefined
}

export const writeStorageBytes = async (files: IFileStorage, path: string, bytes: Uint8Array) => {
  await files.uploadFile(path, streamFromBytes(bytes), bytes.byteLength)
}

const streamFromBlob = async (blob: Blob) => {
  if (typeof blob.stream === 'function') {
    return blob.stream()
  }
  return streamFromBytes(new Uint8Array(await blob.arrayBuffer()))
}

export const writeStorageBlob = async (files: IFileStorage, path: string, blob: Blob) => {
  await files.uploadFile(path, await streamFromBlob(blob), blob.size)
}

const transferConcurrency = 6

/** Maps with bounded concurrency and keeps input order. Rejects after in-flight work settles. */
export const mapConcurrently = async <T, R>(items: readonly T[], run: (item: T) => Promise<R>) => {
  const results = new Array<R>(items.length)
  const failures: unknown[] = []
  let next = 0
  const worker = async () => {
    while (failures.length === 0 && next < items.length) {
      const index = next++
      try {
        results[index] = await run(items[index])
      } catch (error) {
        failures.push(error)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(transferConcurrency, items.length) }, worker))
  if (failures.length > 0) {
    throw failures[0]
  }
  return results
}
