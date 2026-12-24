import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import OpdsBrowser from '@/components/bookshelf/opds/OpdsBrowser.vue'
import { resetMobileHistoryStack } from '@/composables'
import { setHostContext } from '@/hostContext'
import { parseOpdsFeed } from '@/bookshelf/opds/opdsFeed'
import { opdsSearchUrl } from '@/bookshelf/opds/opdsFeed'

const ROOT = 'https://catalog.example/root'
const BOOK = 'https://catalog.example/books/1342'
const SEARCH = 'https://catalog.example/search?q=pride'
const EPUB = 'https://catalog.example/1342.epub'

const searchLink =
  '<link rel="search" type="application/atom+xml" href="https://catalog.example/search?q={searchTerms}"/>'

const feeds = vi.hoisted(() => new Map<string, string>())

const setOpdsHost = () => {
  setHostContext({
    services: {
      opds: {
        id: 'opds',
        list: async ({ folderId, keyword, cursor }: { folderId?: string; keyword?: string; cursor?: string }) => {
          const url = cursor || (keyword ? opdsSearchUrl('https://catalog.example/search?q={searchTerms}', keyword) : folderId) || ''
          const body = feeds.get(url)
          if (!body) {
            throw new Error(`missing feed ${url}`)
          }
          const page = parseOpdsFeed(body, url)
          return {
            entries: page.entries.map((entry) => ({
              id: entry.isFolder ? entry.feedUrl || entry.id : entry.id,
              name: entry.title,
              isFolder: entry.isFolder,
              size: 0,
              modifiedAt: entry.issueDate,
              author: entry.author,
              coverUrl: entry.coverUrl,
              downloadUrl: entry.downloadUrl,
              extension: entry.extension,
            })),
            nextCursor: page.nextUrl,
            searchTemplate: page.search?.template,
            searchDescriptorUrl: page.search?.descriptorUrl,
          }
        },
      },
    },
  } as never)
}

const feed = (inner: string) => `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Catalog</title>
  ${searchLink}
  ${inner}
</feed>`

const input = () => document.querySelector('[data-id="bookshelf-opds-search-input"]') as HTMLInputElement | null

const searchForPride = async () => {
  const field = input()
  expect(field).toBeTruthy()
  field!.value = 'pride'
  field!.dispatchEvent(new Event('input', { bubbles: true }))
  field!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await flushPromises()
  await nextTick()
}

describe('OPDS catalog search', () => {
  beforeEach(() => {
    resetMobileHistoryStack()
    setOpdsHost()
    feeds.clear()
    feeds.set(
      ROOT,
      feed(`
        <entry>
          <title>All Books</title>
          <id>all</id>
          <link rel="subsection" href="${ROOT}/all" type="application/atom+xml"/>
        </entry>
      `),
    )
    feeds.set(
      SEARCH,
      feed(`
        <entry>
          <title>Pride and Prejudice</title>
          <id>pride-hit</id>
          <link rel="subsection" href="${BOOK}" type="application/atom+xml"/>
        </entry>
      `),
    )
    feeds.set(
      BOOK,
      feed(`
        <entry>
          <title>Pride and Prejudice</title>
          <author><name>Austen, Jane</name></author>
          <id>urn:book:1342</id>
          <link rel="http://opds-spec.org/acquisition" href="${EPUB}" type="application/epub+zip"/>
        </entry>
      `),
    )
  })

  afterEach(() => {
    resetMobileHistoryStack()
    document.body.innerHTML = ''
    setHostContext(undefined as never)
  })

  it('restores the keyword and results after opening a hit', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(OpdsBrowser, {
      props: { catalogUrl: ROOT, catalogTitle: 'Project Gutenberg' },
      attachTo: document.body,
      global: { plugins: [pinia] },
    })
    await flushPromises()
    await nextTick()

    expect(document.body.textContent).toContain('All Books')
    await searchForPride()
    expect(document.body.textContent).toContain('Pride and Prejudice')
    expect(document.body.textContent).not.toContain('All Books')

    const hit = document.querySelector(`[data-id="bookshelf-opds-row-${BOOK}"]`) as HTMLButtonElement | null
    expect(hit).toBeTruthy()
    hit!.click()
    await flushPromises()
    await nextTick()

    expect(input()?.value).toBe('')
    expect(document.body.textContent).toContain('Pride and Prejudice')

    const back = document.querySelector('[data-id="bookshelf-opds-up"]') as HTMLButtonElement | null
    expect(back).toBeTruthy()
    back!.click()
    await flushPromises()
    await nextTick()

    expect(input()?.value).toBe('pride')
    expect(input()?.disabled).toBe(false)
    expect(document.body.textContent).toContain('Pride and Prejudice')
    expect(document.body.textContent).not.toContain('All Books')

    wrapper.unmount()
  })

  it('keeps the search field in place and disables it while selecting', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(OpdsBrowser, {
      props: { catalogUrl: ROOT, catalogTitle: 'Project Gutenberg' },
      attachTo: document.body,
      global: { plugins: [pinia] },
    })
    await flushPromises()
    await searchForPride()

    const hit = document.querySelector(`[data-id="bookshelf-opds-row-${BOOK}"]`) as HTMLButtonElement
    hit.click()
    await flushPromises()
    await nextTick()

    const book = document.querySelector(`[data-id="bookshelf-opds-row-${EPUB}"]`) as HTMLButtonElement | null
    expect(book).toBeTruthy()
    const searchBox = document.querySelector('[data-id="bookshelf-opds-search"]')
    expect(searchBox).toBeTruthy()
    book!.click()
    await nextTick()

    expect(document.querySelector('[data-id="bookshelf-opds-search"]')).toBe(searchBox)
    expect(input()?.disabled).toBe(true)
    expect(document.querySelector('[data-id="bookshelf-opds-selection"]')).toBeTruthy()

    const cancel = document.querySelector('[data-id="bookshelf-opds-cancel"]') as HTMLButtonElement
    cancel.click()
    await nextTick()
    expect(document.querySelector('[data-id="bookshelf-opds-search"]')).toBeTruthy()
    expect(input()?.disabled).toBe(false)

    wrapper.unmount()
  })
})
