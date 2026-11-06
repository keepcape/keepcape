import { registerFormatCatalogEntry } from '../formatCatalog'

export const MOBI_EXTENSIONS = ['.mobi', '.azw3'] as const

export const registerMobiFormatCatalog = () => {
  registerFormatCatalogEntry({
    extension: '.mobi',
    cover: 'images/mobi-no-cover.jpg',
  })
  registerFormatCatalogEntry({
    extension: '.azw3',
    cover: 'images/azw3-no-cover.jpg',
  })
}
