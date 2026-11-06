import type { ITextDecoder } from '@foxycape/core/kernal/services/text/ITextDecoder'
import { Buffer } from 'buffer'
import chardet from 'chardet'
import iconv from 'iconv-lite'

export class DefaultTextDecoder implements ITextDecoder {
  async decode(text: ArrayBuffer, _options?: unknown): Promise<string> {
    const encoding = chardet.detect(new Uint8Array(text)) ?? 'utf-8'
    return iconv.decode(Buffer.from(text), encoding)
  }
}
