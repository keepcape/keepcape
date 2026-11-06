import type { IDisposable } from '@foxycape/core/kernal'
import type { HashAlgorithm } from '@foxycape/core/kernal/crypto/ICrypto'
import type { IImage } from '../image/IImage'
import type { HtmlSearchHit, HtmlWorkerSearchRequest } from '../mediaTypes/html/search/searchInText'

export type HashJob = {
  algorithm: HashAlgorithm
  /** When set, only the first N bytes are included in this digest. */
  maxBytes?: number
}

export type IGlobalWorker = IDisposable &
  IImage & {
    /**
     * Compute the MD5 hash of the given file content.
     * A Blob is posted by reference and hashed in chunks inside the worker.
     * @param file File content as Blob, Uint8Array, or ArrayBuffer.
     * @returns The MD5 hash string.
     */
    computeMd5: (file: Blob | Uint8Array | ArrayBuffer) => Promise<string>

    /**
     * Compute a cryptographic hash of the given file content.
     * A Blob is posted by reference and hashed in chunks inside the worker.
     * @param file File content as Blob, Uint8Array, or ArrayBuffer.
     * @param algorithm Optional hash algorithm. Defaults to the worker implementation default.
     * @returns The hash string.
     */
    computeFileHash: (
      file: Blob | Uint8Array | ArrayBuffer,
      algorithm?: 'SHA-1' | 'SHA-256' | 'SHA-512',
    ) => Promise<string>

    /**
     * Compute several digests of the same file in one worker pass.
     * @param file File content as Blob, Uint8Array, or ArrayBuffer.
     * @param specs Algorithms to compute, in result order.
     */
    computeHashes: (
      file: Blob | Uint8Array | ArrayBuffer,
      specs: readonly HashJob[],
    ) => Promise<string[]>

    /**
     * Convert an OffscreenCanvas or ImageBitmap to a Blob.
     * ImageBitmap is preferred after a 2D render: a used OffscreenCanvas
     * often cannot be transferred to a worker.
     * @param source The canvas or bitmap to convert.
     * @param options Optional output type and quality.
     * @returns The image content as a Blob.
     */
    canvasToBlob: (
      source: OffscreenCanvas | ImageBitmap,
      options?: { type?: string; quality?: number },
    ) => Promise<Blob>

    /**
     * Search a chapter's plain text off the main thread.
     */
    search: (request: HtmlWorkerSearchRequest) => Promise<HtmlSearchHit[]>
  }
