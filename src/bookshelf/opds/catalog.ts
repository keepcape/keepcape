export type OpdsFeedFormat = 'atom' | 'opds2'

export type OpdsCatalog = {
  id: string
  url: string
  format: OpdsFeedFormat
  /** Sent as Accept. CBETA answers 406 without application/atom+xml. */
  accept?: string
  titleKey: string
  titleFallback: string
  descriptionKey: string
  descriptionFallback: string
  /** True when the user added this catalog. Built-in catalogs are false. */
  isPrivate: boolean
}

const atomAccept = 'application/atom+xml, application/xml;q=0.9'

export const opdsCatalogs: OpdsCatalog[] = [
  {
    id: 'gutenberg',
    url: 'https://www.gutenberg.org/ebooks/search.opds/',
    format: 'atom',
    accept: atomAccept,
    titleKey: 'bookshelf.importOpdsGutenberg',
    titleFallback: 'Project Gutenberg',
    descriptionKey: 'bookshelf.importOpdsGutenbergHint',
    descriptionFallback: 'Free public-domain ebooks, mostly in English, ready to download',
    isPrivate: false,
  },
  /*
  {
    id: 'cbeta',
    url: 'https://www.cbeta.org/opds',
    format: 'atom',
    accept: 'application/atom+xml',
    titleKey: 'bookshelf.importOpdsCbeta',
    titleFallback: 'CBETA',
    descriptionKey: 'bookshelf.importOpdsCbetaHint',
    descriptionFallback: 'The Chinese Buddhist canon prepared by CBETA, ready to download',
    isPrivate: false,
  },
  {
    id: 'aozora',
    url: 'http://aozora.textlive.net/catalog.opds',
    format: 'atom',
    accept: atomAccept,
    titleKey: 'bookshelf.importOpdsAozora',
    titleFallback: 'Aozora Bunko',
    descriptionKey: 'bookshelf.importOpdsAozoraHint',
    descriptionFallback: 'Japanese literature. Out-of-copyright works can be shared; in-copyright works are for personal reading',
    isPrivate: false,
  },
  {
    id: 'wolne-lektury',
    url: 'https://wolnelektury.pl/opds/',
    format: 'atom',
    accept: atomAccept,
    titleKey: 'bookshelf.importOpdsWolne',
    titleFallback: 'Wolne Lektury',
    descriptionKey: 'bookshelf.importOpdsWolneHint',
    descriptionFallback: 'Polish literature, including school readings. Public domain or freely licensed, ready to download',
    isPrivate: false,
  },
  {
    id: 'textos',
    url: 'https://textos.info/opds',
    format: 'atom',
    accept: atomAccept,
    titleKey: 'bookshelf.importOpdsTextos',
    titleFallback: 'textos.info',
    descriptionKey: 'bookshelf.importOpdsTextosHint',
    descriptionFallback: 'Spanish texts in the public domain, under Creative Commons, or shared with the author\'s permission',
    isPrivate: false,
  },
  */
]

export const opdsCatalogById = (id: string) => opdsCatalogs.find((catalog) => catalog.id === id)

export const opdsImportEntries = opdsCatalogs.map((catalog) => ({
  id: catalog.id,
  titleKey: catalog.titleKey,
  titleFallback: catalog.titleFallback,
  descriptionKey: catalog.descriptionKey,
  descriptionFallback: catalog.descriptionFallback,
}))
