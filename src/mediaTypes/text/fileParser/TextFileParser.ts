import { convertStringToUint8Array } from '@foxycape/core/kernal/common/encoding'
import { SpineFile } from '@foxycape/core/kernal'
import { HtmlFileParser } from '@foxycape/core/mediaTypes/html/fileParser/HtmlFileParser'
import { DefaultTextDecoder } from '../DefaultTextDecoder'

export class TextFileParser extends HtmlFileParser {
  /** Split length must stay fixed so marks on text remain stable. */
  private readonly splitChunkLength = 20000
  private readonly textDecoder = new DefaultTextDecoder()
  private readonly htmlTemplate = `
    <?xml version="1.0" encoding="utf-8"?><!DOCTYPE html>
    <html xmlns="http://www.w3.org/1999/xhtml"><head><title></title></head><body>{texts}</body>
    </html>`
  private readonly splitors = ['\r', '\n']

  override async load(): Promise<void> {
    const result = await this.parseUrl(this.url, { requireMaterializedFile: true })
    const spineFiles = result.spineFiles ?? []
    //for text file, we need to build the spine files
    result.spineFiles.splice(0)
    if ((result.spineFiles?.length ?? 0) == 0) {
      const data = result.data
      if (data?.byteLength > 0) {
        let plainText = await this.textDecoder.decode(data)
        plainText = plainText.replace(/\s+\n/g, '\n').replace(/\s+\r/g, '\r').replace(/\s+\r\n/g, '\r\n')
        spineFiles.push(...this.buildSpineFiles(result.mainUrl, plainText, this.extension))
      } else {
        spineFiles.push(new SpineFile(data, result.mainUrl, this.extension))
      }
    }
    result.spineFiles = spineFiles
    await this.initializeDatas(result)
  }

  private buildSpineFiles(_mainUrl: string, plainText: string, extension: string) {
    const spineFiles: SpineFile[] = []
    if (plainText?.length > this.splitChunkLength) {
      const chunks = plainText.split(new RegExp('([' + this.splitors.join('') + '])'))
      const chunksLength = chunks.length
      let currentText = ''
      let currentTextLength = 0
      let j = 0
      for (let i = 0; i < chunksLength; i += 2) {
        const chunk = chunks[i] + (chunks[i + 1] ?? '')
        currentText += '<p>' + chunk.trim() + '</p>\r\n'
        currentTextLength += chunk.length
        if (currentTextLength >= this.splitChunkLength) {
          const html = this.htmlTemplate.replace('{texts}', currentText)
          spineFiles.push(this.buildSpineFile(j + '.html', html, extension))
          j++
          currentText = ''
          currentTextLength = 0
        }
      }
      if (currentTextLength > 0) {
        const html = this.htmlTemplate.replace('{texts}', currentText)
        spineFiles.push(this.buildSpineFile(j + '.html', html, extension))
      }
    } else {
      const chunks = plainText.split(new RegExp('([' + this.splitors.join('') + '])'))
      const chunksLength = chunks.length
      let currentText = ''
      for (let i = 0; i < chunksLength; i += 2) {
        const chunk = chunks[i] + (chunks[i + 1] ?? '')
        currentText += '<p>' + chunk.trim() + '</p>\r\n'
      }
      const html = this.htmlTemplate.replace('{texts}', currentText)
      spineFiles.push(this.buildSpineFile('0.html', html, extension))
    }
    return spineFiles
  }

  private buildSpineFile(url: string, plainText: string, extension: string) {
    const data = convertStringToUint8Array(plainText ?? '').buffer as ArrayBuffer
    return new SpineFile(data, url, extension)
  }
}
