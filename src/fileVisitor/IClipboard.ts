export interface IClipboard {
  /** `doc` is the content document used by the web execCommand fallback. */
  writeText: (text: string, doc?: Document) => Promise<void>
  writeImage: (data: Blob) => Promise<void>
  /** Whether this clipboard can store an image of `mimeType` without converting it. */
  supportsImageType: (mimeType: string) => boolean
}
