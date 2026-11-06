import type { IFileParser } from '@foxycape/core/kernal'
import { registerTextBuilderFactory } from '@/services/texts/getTextBuilder'
import { PdfTextBuilder } from './PdfTextBuilder'

const normalizeExtension = (extension: string | undefined) =>
  (extension ?? '').toLowerCase().replace(/^\./, '')

const createPdfTextBuilder = (fileParser: IFileParser) => {
  if (normalizeExtension(fileParser.extension) !== 'pdf') {
    return null
  }
  return new PdfTextBuilder(fileParser)
}

let registered = false

export const registerPdfTextBuilder = () => {
  if (registered) {
    return
  }
  registered = true
  registerTextBuilderFactory(createPdfTextBuilder)
}
