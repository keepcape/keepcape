import { registerFormatCatalogEntry } from '../formatCatalog'

export const PDF_EXTENSIONS = ['.pdf'] as const

export const registerPdfFormatCatalog = () => {
  registerFormatCatalogEntry({
    extension: '.pdf',
    cover: 'images/pdf-no-cover.jpg',
    tabIcon: 'images/pdf.png',
  })
}
