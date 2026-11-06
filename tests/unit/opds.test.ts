import { describe, expect, it } from 'vitest'
import { opdsImportEntries } from '@/bookshelf/import/importCatalogs'
import { opdsCatalogById, opdsCatalogs } from '@/bookshelf/opds/catalog'
import {
  collapseOpdsCrumbs,
  opdsCachedEntries,
  opdsDownloadFileName,
  opdsHasMore,
  opdsNextPageUrl,
  opdsSearchUrl,
  parseOpenSearchTemplate,
  parseOpdsFeed,
  storeOpdsFolderPage,
} from '@/bookshelf/opds/opdsFeed'

const atomFeed = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Catalog</title>
  <link rel="next" href="page2.atom" type="application/atom+xml"/>
  <entry>
    <title>Novels</title>
    <summary type="html">&lt;p&gt;Stories &amp;amp; tales&lt;/p&gt;</summary>
    <link rel="subsection" href="novels.atom" type="application/atom+xml;profile=opds-catalog"/>
  </entry>
  <entry>
    <title>Pride</title>
    <author><name>Austen</name></author>
    <id>urn:pride</id>
    <link rel="http://opds-spec.org/acquisition" href="/books/pride.html" type="text/html"/>
    <link rel="http://opds-spec.org/acquisition/borrow" href="/books/pride-borrow.epub" type="application/epub+zip"/>
    <link rel="http://opds-spec.org/acquisition" href="/books/pride.pdf" type="application/pdf"/>
    <link rel="http://opds-spec.org/acquisition/open-access" href="/books/pride.epub.noimages" type="application/epub+zip"/>
    <link rel="http://opds-spec.org/acquisition/open-access" href="/books/pride.epub.images" type="application/epub+zip"/>
  </entry>
  <entry>
    <title>Nested</title>
    <link rel="http://opds-spec.org/acquisition" type="application/atom+xml;type=entry">
      <link rel="http://opds-spec.org/acquisition" href="nested.epub" type="application/epub+zip"/>
    </link>
  </entry>
  <entry>
    <title>Related only</title>
    <link rel="related" href="/author.atom" type="application/atom+xml"/>
    <link rel="http://opds-spec.org/acquisition" href="/books/related.epub" type="application/epub+zip"/>
  </entry>
</feed>`

const opds2Feed = {
  metadata: { title: 'Library' },
  links: [
    { rel: 'self', href: 'https://example.com/opds', type: 'application/opds+json' },
    { rel: 'next', href: '/opds?page=2', type: 'application/opds+json' },
  ],
  navigation: [
    {
      rel: 'subsection',
      href: '/section',
      title: 'Section',
      type: 'application/opds+json',
    },
  ],
  publications: [
    {
      metadata: { title: 'Borrowed', author: 'Ann' },
      links: [
        {
          rel: 'http://opds-spec.org/acquisition/borrow',
          href: '/b.epub',
          type: 'application/epub+zip',
        },
      ],
    },
    {
      metadata: {
        title: 'Free',
        author: [{ name: 'Bea' }],
        description: '<p>Hello</p>',
      },
      links: [
        {
          rel: 'http://opds-spec.org/acquisition/open-access',
          href: 'free.epub',
          type: 'application/epub+zip',
        },
      ],
    },
  ],
  groups: [
    {
      metadata: { title: 'Group' },
      links: [{ rel: 'self', href: '/group.json', type: 'application/opds+json' }],
      publications: [
        {
          metadata: { title: 'Hidden' },
          links: [
            {
              rel: 'http://opds-spec.org/acquisition',
              href: '/hidden.epub',
              type: 'application/epub+zip',
            },
          ],
        },
      ],
    },
    {
      metadata: { title: 'Loose' },
      publications: [
        {
          metadata: { title: 'Loose Book' },
          links: [
            {
              rel: 'http://opds-spec.org/acquisition',
              href: '/loose.pdf',
              type: 'application/pdf',
            },
          ],
        },
      ],
    },
  ],
}

const aozoraIndex = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http:purl.org/dc/terms" xmlns:opds="http://opds-spec.org/2010/catalog" xml:lang="ja">
  <title>青空文庫 OPDS | 作品インデックス</title>
  <id>http://aozora.textlive.net/works/index.opds</id>
  <link href="http://aozora.textlive.net/catalog.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation" rel="start"/>
  <link href="http://aozora.textlive.net/works/index.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation" rel="self"/>
  <updated>2026-11-03T20:57:09+09:00</updated>
  <entry>
    <title>あ行</title>
    <id>http://aozora.textlive.net/works/index/10.opds</id>
    <link href="http://aozora.textlive.net/works/index/10.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
    <updated>2026-11-03T20:57:09+09:00</updated>
  </entry>
  <entry>
    <title>か行</title>
    <id>http://aozora.textlive.net/works/index/20.opds</id>
    <link href="http://aozora.textlive.net/works/index/20.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
    <updated>2026-11-03T20:57:09+09:00</updated>
  </entry>
  <entry>
    <title>さ行</title>
    <id>http://aozora.textlive.net/works/index/30.opds</id>
    <link href="http://aozora.textlive.net/works/index/30.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
    <updated>2026-11-03T20:57:09+09:00</updated>
  </entry>
  <entry>
    <title>た行</title>
    <id>http://aozora.textlive.net/works/index/40.opds</id>
    <link href="http://aozora.textlive.net/works/index/40.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
    <updated>2026-11-03T20:57:09+09:00</updated>
  </entry>
  <entry>
    <title>な行</title>
    <id>http://aozora.textlive.net/works/index/50.opds</id>
    <link href="http://aozora.textlive.net/works/index/50.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
    <updated>2026-11-03T20:57:09+09:00</updated>
  </entry>
  <entry>
    <title>は行</title>
    <id>http://aozora.textlive.net/works/index/60.opds</id>
    <link href="http://aozora.textlive.net/works/index/60.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
    <updated>2026-11-03T20:57:09+09:00</updated>
  </entry>
  <entry>
    <title>ま行</title>
    <id>http://aozora.textlive.net/works/index/70.opds</id>
    <link href="http://aozora.textlive.net/works/index/70.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
    <updated>2026-11-03T20:57:09+09:00</updated>
  </entry>
  <entry>
    <title>や行</title>
    <id>http://aozora.textlive.net/works/index/80.opds</id>
    <link href="http://aozora.textlive.net/works/index/80.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
    <updated>2026-11-03T20:57:09+09:00</updated>
  </entry>
  <entry>
    <title>ら行</title>
    <id>http://aozora.textlive.net/works/index/90.opds</id>
    <link href="http://aozora.textlive.net/works/index/90.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
    <updated>2026-11-03T20:57:09+09:00</updated>
  </entry>
  <entry>
    <title>わ行</title>
    <id>http://aozora.textlive.net/works/index/100.opds</id>
    <link href="http://aozora.textlive.net/works/index/100.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
    <updated>2026-11-03T20:57:09+09:00</updated>
  </entry>
  <entry>
    <title>ん行</title>
    <id>http://aozora.textlive.net/works/index/110.opds</id>
    <link href="http://aozora.textlive.net/works/index/110.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
    <updated>2026-11-03T20:57:09+09:00</updated>
  </entry>
</feed>`

const gutenbergEditions = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>A Room with a View by E. M. Forster</title>
  <entry>
    <title>A Room with a View</title>
    <author><name>Forster, E. M. (Edward Morgan)</name></author>
    <link rel="http://opds-spec.org/acquisition" href="https://www.gutenberg.org/ebooks/2641.epub.noimages" type="application/epub+zip"/>
  </entry>
  <entry>
    <title>A Room with a View</title>
    <author><name>Forster, E. M. (Edward Morgan)</name></author>
    <link rel="http://opds-spec.org/acquisition" href="https://www.gutenberg.org/ebooks/2641.epub3.images" type="application/epub+zip"/>
    <link rel="http://opds-spec.org/acquisition" href="https://www.gutenberg.org/ebooks/2641.epub.images" type="application/epub+zip"/>
  </entry>
  <entry>
    <title>A Room with a View</title>
    <author><name>Someone Else</name></author>
    <link rel="http://opds-spec.org/acquisition" href="https://example.com/other.epub" type="application/epub+zip"/>
  </entry>
  <entry>
    <title>Novels</title>
    <link rel="subsection" href="novels.atom" type="application/atom+xml"/>
  </entry>
  <entry>
    <title>Novels</title>
    <link rel="subsection" href="more-novels.atom" type="application/atom+xml"/>
  </entry>
</feed>`

describe('opds catalogs', () => {
  it('lists the built-in catalogs without a separate Gutenberg Chinese feed', () => {
    expect(opdsImportEntries.map((entry) => entry.id)).toEqual(['gutenberg'])
    expect(opdsCatalogs.map((catalog) => catalog.id)).toEqual(opdsImportEntries.map((entry) => entry.id))
    expect(opdsCatalogById('gutenberg')?.url).toBe('https://www.gutenberg.org/ebooks/search.opds/')
    expect(opdsCatalogs.every((catalog) => catalog.isPrivate === false)).toBe(true)
    expect(opdsCatalogs.some((catalog) => catalog.url.includes('l.zh'))).toBe(false)
    expect(opdsCatalogById('open-library')).toBeUndefined()
    expect(opdsImportEntries.every((entry) => entry.titleKey && entry.descriptionKey)).toBe(true)
  })
})

describe('opds feed', () => {
  it('reads an atom catalog into folders, books, and a next page', () => {
    const page = parseOpdsFeed(atomFeed, 'https://example.com/opds/root.atom')
    expect(page.nextUrl).toBe('https://example.com/opds/page2.atom')
    expect(page.entries.map((entry) => entry.title)).toEqual(['Novels', 'Nested', 'Pride', 'Related only'])
    expect(page.entries[0]).toMatchObject({
      isFolder: true,
      feedUrl: 'https://example.com/opds/novels.atom',
      summary: 'Stories & tales',
    })
    expect(page.entries[1]).toMatchObject({
      isFolder: false,
      downloadUrl: 'https://example.com/opds/nested.epub',
      extension: '.epub',
    })
    expect(page.entries[2]).toMatchObject({
      isFolder: false,
      author: 'Austen',
      downloadUrl: 'https://example.com/books/pride.epub.images',
      extension: '.epub',
    })
    expect(page.entries[3]).toMatchObject({
      isFolder: false,
      downloadUrl: 'https://example.com/books/related.epub',
      extension: '.epub',
    })
  })

  it('keeps one illustrated file when Gutenberg lists two editions of the same book', () => {
    const page = parseOpdsFeed(gutenbergEditions, 'https://www.gutenberg.org/ebooks/2641.opds')
    expect(page.entries.filter((entry) => entry.title === 'A Room with a View')).toEqual([
      expect.objectContaining({
        isFolder: false,
        author: 'Forster, E. M. (Edward Morgan)',
        downloadUrl: 'https://www.gutenberg.org/ebooks/2641.epub3.images',
        extension: '.epub',
      }),
      expect.objectContaining({
        isFolder: false,
        author: 'Someone Else',
        downloadUrl: 'https://example.com/other.epub',
      }),
    ])
    expect(page.entries.filter((entry) => entry.isFolder).map((entry) => entry.feedUrl)).toEqual([
      'https://www.gutenberg.org/ebooks/novels.atom',
      'https://www.gutenberg.org/ebooks/more-novels.atom',
    ])
  })

  it('reads Aozora navigation links that omit rel as folders', () => {
    const page = parseOpdsFeed(aozoraIndex, 'http://aozora.textlive.net/works/index.opds')
    expect(page.entries.map((entry) => entry.title)).toEqual([
      'あ行',
      'か行',
      'さ行',
      'た行',
      'な行',
      'は行',
      'ま行',
      'や行',
      'ら行',
      'わ行',
      'ん行',
    ])
    expect(page.entries.every((entry) => entry.isFolder)).toBe(true)
    expect(page.entries.map((entry) => entry.feedUrl)).toEqual([
      'http://aozora.textlive.net/works/index/10.opds',
      'http://aozora.textlive.net/works/index/20.opds',
      'http://aozora.textlive.net/works/index/30.opds',
      'http://aozora.textlive.net/works/index/40.opds',
      'http://aozora.textlive.net/works/index/50.opds',
      'http://aozora.textlive.net/works/index/60.opds',
      'http://aozora.textlive.net/works/index/70.opds',
      'http://aozora.textlive.net/works/index/80.opds',
      'http://aozora.textlive.net/works/index/90.opds',
      'http://aozora.textlive.net/works/index/100.opds',
      'http://aozora.textlive.net/works/index/110.opds',
    ])
  })

  it('reads an alternate catalog link as a folder', () => {
    const page = parseOpdsFeed(
      `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <title>Authors</title>
    <link rel="alternate" href="authors.opds" type="application/atom+xml;profile=opds-catalog;kind=navigation"/>
  </entry>
</feed>`,
      'https://example.com/opds/root.atom',
    )
    expect(page.entries).toEqual([
      expect.objectContaining({
        title: 'Authors',
        isFolder: true,
        feedUrl: 'https://example.com/opds/authors.opds',
      }),
    ])
  })

  it('reads an OPDS 2 catalog and keeps borrow-only books visible', () => {
    const page = parseOpdsFeed(opds2Feed, 'https://example.com/opds')
    expect(page.nextUrl).toBe('https://example.com/opds?page=2')
    expect(page.entries.map((entry) => entry.title)).toEqual(['Group', 'Section', 'Borrowed', 'Free', 'Loose Book'])
    expect(page.entries[0]).toMatchObject({
      isFolder: true,
      feedUrl: 'https://example.com/group.json',
    })
    expect(page.entries.find((entry) => entry.title === 'Borrowed')).toMatchObject({
      isFolder: false,
      downloadUrl: undefined,
    })
    expect(page.entries.find((entry) => entry.title === 'Free')).toMatchObject({
      isFolder: false,
      author: 'Bea',
      summary: 'Hello',
      downloadUrl: 'https://example.com/free.epub',
      extension: '.epub',
    })
    expect(page.entries.find((entry) => entry.title === 'Loose Book')).toMatchObject({
      downloadUrl: 'https://example.com/loose.pdf',
      extension: '.pdf',
    })
    expect(page.entries.some((entry) => entry.title === 'Hidden')).toBe(false)
  })

  it('lists an Open Library book instead of its related author feed', () => {
    const page = parseOpdsFeed(
      JSON.stringify({
        metadata: { title: 'Rick Riordan' },
        links: [{ rel: 'next', href: '/opds?page=2', type: 'application/opds+json' }],
        publications: [
          {
            metadata: {
              title: 'The Lightning Thief',
              author: [{ name: 'Rick Riordan' }],
              description: 'Percy discovers he is a demigod.',
              publisher: { name: 'Disney Hyperion' },
            },
            images: [{ rel: 'cover', href: 'https://covers.openlibrary.org/b/id/1-M.jpg', type: 'image/jpeg' }],
            links: [
              { rel: 'self', href: '/works/OL123W', type: 'application/opds-publication+json' },
              {
                rel: 'related',
                href: '/authors/OL1A/opds',
                type: 'application/opds+json',
                title: 'More by Rick Riordan',
              },
              {
                rel: 'alternate',
                href: '/books/OL1M',
                type: 'text/html',
                properties: { edition: { published: '2014-01-01' } },
              },
              { rel: 'http://opds-spec.org/acquisition/borrow', href: '/borrow', type: 'application/epub+zip' },
            ],
          },
        ],
      }),
      'https://openlibrary.org/authors/OL1A/opds',
    )
    expect(page.entries.map((entry) => entry.title)).toEqual(['The Lightning Thief'])
    expect(page.nextUrl).toBe('https://openlibrary.org/opds?page=2')
    expect(page.entries[0]).toMatchObject({
      isFolder: false,
      author: 'Rick Riordan',
      publisher: 'Disney Hyperion',
      issueDate: '2014-01-01',
      coverUrl: 'https://covers.openlibrary.org/b/id/1-M.jpg',
      downloadUrl: undefined,
    })
  })

  it('rejects a document that is not a catalog', () => {
    expect(() => parseOpdsFeed('<html></html>', 'https://example.com/opds')).toThrow(
      'Could not read the catalog',
    )
  })

  it('builds a file name and keeps paged catalog entries', () => {
    expect(opdsDownloadFileName('Pride and Prejudice', '.epub')).toBe('Pride_and_Prejudice.epub')
    expect(opdsDownloadFileName('Already.epub', '.epub')).toBe('Already.epub')
    expect(collapseOpdsCrumbs([
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      { id: 'c', name: 'C' },
      { id: 'd', name: 'D' },
    ]).map((item) => (item.kind === 'crumb' ? item.name : '…'))).toEqual(['A', '…', 'C', 'D'])

    const cache = storeOpdsFolderPage(undefined, {
      entries: [
        {
          id: 'book',
          title: 'Story',
          author: '',
          summary: '',
          publisher: '',
          issueDate: '',
          coverUrl: '',
          isFolder: false,
          downloadUrl: 'https://example.com/story.epub',
          extension: '.epub',
        },
      ],
      nextUrl: 'https://example.com/next',
    })
    expect(opdsHasMore(cache)).toBe(true)
    expect(opdsNextPageUrl('https://example.com/root', cache)).toBe('https://example.com/next')
    expect(opdsCachedEntries(cache)).toHaveLength(1)
    expect(opdsNextPageUrl('https://example.com/root', undefined)).toBe('https://example.com/root')
  })

  it('treats an https OPDS acquisition link as a downloadable epub', () => {
    const page = parseOpdsFeed(
      `<?xml version='1.0' encoding='UTF-8' ?>
      <feed xmlns="https://www.w3.org/2005/Atom" xmlns:dc="https://purl.org/dc/terms/">
        <title>CBETA ePub OPDS Catalog C057</title>
        <entry>
          <title>C057n1163 一切經音義(第16卷-第25卷) (10卷)</title>
          <id>https://cbetaonline.dila.edu.tw/getData.php?type=ebooks_export&amp;export_type=epub&amp;work=C1163</id>
          <author><name>【唐 玄應撰】</name></author>
          <dc:publisher>中華大藏經編輯局 編 / 北京：中華書局, 1984-1997.</dc:publisher>
          <link rel='https://opds-spec.org/acquisition'
            href='https://cbetaonline.dila.edu.tw/getData.php?type=ebooks_export&amp;export_type=epub&amp;work=C1163'
            type='application/epub+zip'/>
          <link rel='https://opds-spec.org/image'
            href='https://www.cbeta.org/opds/covers.png'
            type='image/png'/>
          <link rel='https://opds-spec.org/image/thumbnail'
            href='https://www.cbeta.org/opds/covers_thmb.png'
            type='image/png'/>
        </entry>
        <entry>
          <title>Borrowed</title>
          <link rel='https://opds-spec.org/acquisition/borrow'
            href='https://example.com/borrow.epub'
            type='application/epub+zip'/>
        </entry>
      </feed>`,
      'https://archive2.cbeta.org/opds/index.php?vol=C057',
    )
    expect(page.entries.find((entry) => entry.title.startsWith('C057n1163'))).toMatchObject({
      isFolder: false,
      author: '【唐 玄應撰】',
      downloadUrl:
        'https://cbetaonline.dila.edu.tw/getData.php?type=ebooks_export&export_type=epub&work=C1163',
      extension: '.epub',
      coverUrl: 'https://www.cbeta.org/opds/covers.png',
    })
    expect(page.entries.find((entry) => entry.title === 'Borrowed')).toMatchObject({
      downloadUrl: undefined,
    })
  })
})

const pngDataUri = (width: number, height: number) => {
  const bytes = new Uint8Array(24)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return `data:image/png;base64,${btoa(binary)}`
}

const iconFeed = (thumbnail: string) => `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>All Books</title>
  <link rel="search" type="application/atom+xml" href="search.php?searchTerm={searchTerms}&amp;start={startPage?}"/>
  <link rel="search" type="application/opensearchdescription+xml" href="https://www.gutenberg.org/catalog/osd-books.xml"/>
  <entry>
    <title>Pride and Prejudice</title>
    <content type="text">Jane Austen</content>
    <link rel="subsection" href="/ebooks/1342.opds" type="application/atom+xml;profile=opds-catalog"/>
    <link rel="http://opds-spec.org/image/thumbnail" type="image/png" href="${thumbnail}"/>
  </entry>
  <entry>
    <title>With Cover</title>
    <author><name>Austen, Jane</name></author>
    <published>1998-06-01T00:00:00+00:00</published>
    <id>urn:gutenberg:1342</id>
    <content type="xhtml"><div>
      <p>This edition had all images removed.</p>
      <p>Summary: Elizabeth learns to see past first impressions.</p>
      <p>Author: Austen, Jane, 1775-1817</p>
    </div></content>
    <link rel="http://opds-spec.org/image" type="image/jpeg" href="https://www.gutenberg.org/cache/epub/1342/pg1342.cover.medium.jpg"/>
    <link rel="http://opds-spec.org/acquisition" href="https://www.gutenberg.org/ebooks/1342.epub.images" type="application/epub+zip"/>
  </entry>
</feed>`

describe('opds search and covers', () => {
  it('keeps an inline search template and ignores a tiny folder icon', () => {
    const page = parseOpdsFeed(iconFeed(pngDataUri(22, 22)), 'https://www.cbeta.org/opds/index.php')
    expect(page.search).toEqual({
      template: 'https://www.cbeta.org/opds/search.php?searchTerm={searchTerms}&start={startPage?}',
    })
    expect(opdsSearchUrl(page.search?.template ?? '', 'pride prejudice')).toBe(
      'https://www.cbeta.org/opds/search.php?searchTerm=pride%20prejudice',
    )
    expect(page.entries.find((entry) => entry.title === 'Pride and Prejudice')).toMatchObject({
      isFolder: true,
      coverUrl: '',
      summary: 'Jane Austen',
    })
    expect(page.entries.find((entry) => entry.title === 'With Cover')).toMatchObject({
      isFolder: false,
      coverUrl: 'https://www.gutenberg.org/cache/epub/1342/pg1342.cover.medium.jpg',
      summary: 'Elizabeth learns to see past first impressions.',
      issueDate: '1998-06-01T00:00:00+00:00',
    })
  })

  it('keeps a data image when it is large enough to be a cover', () => {
    const page = parseOpdsFeed(iconFeed(pngDataUri(80, 120)), 'https://www.cbeta.org/opds/index.php')
    expect(page.entries.find((entry) => entry.title === 'Pride and Prejudice')?.coverUrl).toBe(pngDataUri(80, 120))
  })

  it('reads an OpenSearch description when the feed only points at one', () => {
    const page = parseOpdsFeed(
      `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <title>Project Gutenberg</title>
        <link rel="search" type="application/opensearchdescription+xml" href="/catalog/osd-books.xml"/>
      </feed>`,
      'https://www.gutenberg.org/ebooks.opds/',
    )
    expect(page.search).toEqual({
      descriptorUrl: 'https://www.gutenberg.org/catalog/osd-books.xml',
    })
    expect(
      parseOpenSearchTemplate(
        `<?xml version="1.0" encoding="UTF-8"?>
        <OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">
          <Url type="text/html" template="https://www.gutenberg.org/ebooks/search/?query={searchTerms}"/>
          <Url type="application/atom+xml" template="/ebooks/search.opds/?query={searchTerms}"/>
        </OpenSearchDescription>`,
        'https://www.gutenberg.org/catalog/osd-books.xml',
      ),
    ).toBe('https://www.gutenberg.org/ebooks/search.opds/?query={searchTerms}')
  })
})
