import type { IDisposable } from '@foxycape/core/kernal'

export interface IOPFSWorker extends IDisposable {
  /**
   * Save a file into OPFS.
   * @param filePath Relative OPFS path
   * @param data File bytes (transferred)
   * @param mimetype MIME type
   */
  saveFile: (filePath: string, data: ArrayBuffer, mimetype: string) => Promise<{ filePath: string }>

  /**
   * Write bytes at an offset. Existing bytes outside that span stay in place.
   */
  writeAt: (filePath: string, position: number, data: ArrayBuffer) => Promise<void>

  /**
   * Return the OPFS file. Bytes stay on disk until the caller reads them.
   * When the cloned file is unreadable, the proxy reads the bytes instead.
   */
  readFile: (filePath: string) => Promise<Blob>

  /**
   * Read `length` bytes starting at `offset` without loading the rest of the file.
   */
  readFileChunk: (filePath: string, offset: number, length: number) => Promise<Uint8Array>

  /**
   * Delete a file from OPFS.
   */
  deleteFile: (filePath: string) => Promise<void>

  /**
   * Move a file onto its final cache path after a successful download.
   */
  moveFile: (fromPath: string, toPath: string) => Promise<{ filePath: string }>

  /**
   * Check whether a file exists in OPFS.
   */
  fileExists: (filePath: string) => Promise<boolean>

  /**
   * Get file size in bytes.
   */
  getFileSize: (filePath: string) => Promise<number>

  /**
   * List files in a directory (non-recursive).
   * @param dirPath Directory path; omit or empty for OPFS root
   */
  listFiles: (dirPath?: string) => Promise<string[]>

  /**
   * Delete a directory recursively. Empty path clears the OPFS root.
   */
  deleteDirectory: (dirPath: string) => Promise<void>

  /**
   * Get directory size in bytes (recursive).
   * @param dirPath Directory path; omit or empty for OPFS root
   */
  getDirectorySize: (dirPath?: string) => Promise<number>
}
