import { registerFormatCatalogEntry } from '../formatCatalog'

export const HTML_EXTENSIONS = ['.html', '.xhtml', '.htm', '.xml'] as const

export const registerHtmlFormatCatalog = () => {
  for (const extension of HTML_EXTENSIONS) {
    registerFormatCatalogEntry({ extension })
  }
}
