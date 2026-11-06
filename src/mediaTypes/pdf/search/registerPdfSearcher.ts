import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'
import { registerSearcherFactory, type SearcherFactoryContext } from '@/services/search/createSearcher'
import { PdfSearcher } from './PdfSearcher'

const createPdfSearcher = ({ reader, storage }: SearcherFactoryContext) => {
  const renderer = reader.getRenderer()
  if (!isPdfRenderer(renderer)) {
    return null
  }
  return new PdfSearcher(renderer, storage)
}

let registered = false

export const registerPdfSearcher = () => {
  if (registered) {
    return
  }
  registered = true
  registerSearcherFactory(createPdfSearcher)
}
