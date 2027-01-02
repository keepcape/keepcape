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

export const writeStorageText = async (files: IFileStorage, path: string, text: string) => {
  const bytes = new TextEncoder().encode(text)
  await files.uploadFile(path, streamFromBytes(bytes), bytes.byteLength)
}

export const readStorageBlob = async (files: IFileStorage, path: string) => {
  const stream = await files.downloadFile(path)
  if (!stream) {
    return undefined
  }
  return new Blob([await bytesFromStream(stream)])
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
