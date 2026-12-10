export const MOBI_EXTENSIONS = ['.mobi', '.azw3'] as const

export const MOBI_CATALOG_ENTRIES = [
  {
    extension: '.mobi',
    formatId: 'mobi' as const,
    cover: 'images/mobi-no-cover.jpg',
    fileIcon: 'images/mobi.svg',
  },
  {
    extension: '.azw3',
    formatId: 'mobi' as const,
    cover: 'images/azw3-no-cover.jpg',
    fileIcon: 'images/azw3.svg',
  },
]
