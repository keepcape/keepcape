export interface IClipboard {
  /** `doc` is the content document used by the web execCommand fallback. */
  writeText: (text: string, doc?: Document) => Promise<void>
  writeImage: (data: Blob) => Promise<void>
}
