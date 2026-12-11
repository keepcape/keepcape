import { PdfFileParser } from '@foxycape/core/mediaTypes/pdf/fileParser/PdfFileParser'
import { getPageText } from '@foxycape/core/mediaTypes/pdf/shared/text/pageText'
import { PdfImageBuilder, type PdfCoverEncoder } from './PdfImageBuilder'

const COVER_TEXT_OPTIONS = {
  removeCJWhitespace: true,
  removeConsecutiveBlankLine: true,
  removeConsecutiveWhitespaceCharacters: true,
  combineLines: true,
  convertEOLToCRLF: true,
}

export class CustomPdfFileParser extends PdfFileParser {
  coverEncoder?: PdfCoverEncoder

  override async getCover(width: number, height: number): Promise<Blob> {
    width = width || 250
    height = height || 250

    const entryFile = await this.getEntryFile()
    const doc = await this.getPdfDocument(entryFile)
    const numberOfPages = doc.numPages
    for (let i = 1; i <= numberOfPages; i++) {
      const page = await doc.getPage(i)
      const destBlob = await PdfImageBuilder.build(page, width, height, this.coverEncoder)
      if (destBlob.size > 10 * 1024) {
        return destBlob
      }
      if (destBlob.size > 2 * 1024 && destBlob.size <= 10 * 1024) {
        const text = await getPageText(page, COVER_TEXT_OPTIONS)
        if (text?.trim()) {
          return destBlob
        }
      }
    }

    const page = await doc.getPage(1)
    const textContent = await page.getTextContent()
    const text = textContent.items
      .map((item) => ('str' in item ? item.str : ''))
      .join('')
    if (text) {
      return PdfImageBuilder.build(page, width, height, this.coverEncoder)
    }
    return null
  }
}
