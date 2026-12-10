import type { IFileParser } from '@foxycape/core/kernal'
import type { ISpineTextsFileStore } from '@/services/texts/ISpineTextsFileStore'
import { registerTextBuilderFactory } from '@/services/texts/getTextBuilder'
import { PdfTextBuilder } from './PdfTextBuilder'

const normalizeExtension = (extension: string | undefined) =>
  (extension ?? '').toLowerCase().replace(/^\./, '')

let spineTextsFileStore: ISpineTextsFileStore | undefined

const createPdfTextBuilder = (fileParser: IFileParser) => {
  if (normalizeExtension(fileParser.extension) !== 'pdf') {
    return null
  }
  return new PdfTextBuilder(fileParser, spineTextsFileStore)
}

let registered = false

export const registerPdfTextBuilder = (store?: ISpineTextsFileStore) => {
  if (store) {
    spineTextsFileStore = store
  }
  if (registered) {
    return
  }
  registered = true
  registerTextBuilderFactory(createPdfTextBuilder)
}
