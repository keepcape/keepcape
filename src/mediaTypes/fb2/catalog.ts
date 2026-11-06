import { registerFormatCatalogEntry } from '../formatCatalog'

export const FB2_EXTENSIONS = ['.fb2'] as const

export const registerFb2FormatCatalog = () => {
  registerFormatCatalogEntry({
    extension: '.fb2',
    cover: 'images/fb2-no-cover.jpg',
  })
}
