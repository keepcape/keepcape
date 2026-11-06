import { FulltextHtmlSearcher } from '@/mediaTypes/html/fulltext/FulltextHtmlSearcher'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import { registerSearcherFactory, type SearcherFactoryContext } from '@/services/search/createSearcher'
import { HtmlSearcher } from './HtmlSearcher'

const createHtmlSearcher = ({ reader, storage, globalWorker, options }: SearcherFactoryContext) => {
  const renderer = reader.getRenderer()
  if (!isHtmlRenderer(renderer)) {
    return null
  }
  if (options?.fulltext) {
    return new FulltextHtmlSearcher(renderer, globalWorker, storage, options.fulltext)
  }
  return new HtmlSearcher(renderer, globalWorker, storage)
}

let registered = false

export const registerHtmlSearcher = () => {
  if (registered) {
    return
  }
  registered = true
  registerSearcherFactory(createHtmlSearcher)
}
