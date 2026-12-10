import { registerFormatCatalogEntry } from '../formatCatalog'

export const TEXT_EXTENSIONS = ['.txt'] as const

export const registerTextFormatCatalog = () => {
  registerFormatCatalogEntry({
    extension: '.txt',
    cover: 'images/txt-no-cover.jpg',
  })
}
