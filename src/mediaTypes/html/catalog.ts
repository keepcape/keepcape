export const HTML_EXTENSIONS = ['.html', '.xhtml', '.htm', '.xml'] as const

export const HTML_CATALOG_ENTRIES = HTML_EXTENSIONS.map((extension) => ({
  extension,
  formatId: 'html' as const,
}))
