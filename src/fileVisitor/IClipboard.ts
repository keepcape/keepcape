export interface IClipboard {
  writeText: (text: string) => Promise<void>
  writeImage: (data: Blob) => Promise<void>
}
