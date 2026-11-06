import { registerFormatCatalogEntry } from '../formatCatalog'

export const EPUB_EXTENSIONS = ['.epub'] as const

export const registerEpubFormatCatalog = () => {
  registerFormatCatalogEntry({
    extension: '.epub',
    cover: 'images/epub-no-cover.jpg',
    tabIcon: 'images/epub.png',
  })
}
