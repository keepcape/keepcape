/**
 * Bytes at a caller-defined path under the drive root.
 * Each drive implements this on its own. Uploads do not carry mimeType.
 */
export interface IFileStorage {
  hasFile: (path: string) => Promise<boolean>
  /** Missing paths return undefined. The caller consumes or cancels the stream. */
  downloadFile: (path: string) => Promise<ReadableStream<Uint8Array> | undefined>
  uploadFile: (path: string, body: ReadableStream<Uint8Array>, size: number) => Promise<void>
  /** Missing paths are already deleted. */
  deleteFile: (path: string) => Promise<void>
}
