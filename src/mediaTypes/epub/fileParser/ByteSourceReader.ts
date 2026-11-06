import type { IByteSource } from '@foxycape/core/kernal/io/IByteSource'
import { Reader } from '@zip.js/zip.js'

/** Random-access zip reader over an {@link IByteSource}. Each read is a byte range. */
export class ByteSourceReader extends Reader<IByteSource> {
  constructor(private readonly source: IByteSource) {
    super(source)
    this.size = source.size
  }

  override async readUint8Array(index: number, length: number): Promise<Uint8Array> {
    if (length <= 0 || index >= this.source.size) {
      return new Uint8Array(0)
    }
    const end = Math.min(index + length, this.source.size)
    return this.source.read(index, end)
  }
}
