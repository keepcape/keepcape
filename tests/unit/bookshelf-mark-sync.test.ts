import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import MarkAsMenuContent from '@/components/bookshelf/MarkAsMenuContent.vue'
import type { BookshelfItem } from '@/bookshelf/types'
import { setHostContext } from '@/hostContext'

const book = (overrides: Partial<BookshelfItem> = {}): BookshelfItem => ({
  from: 'local',
  fileName: `${overrides.simpleId ?? 'x'}.epub`,
  ...overrides,
})

const mountMenu = (resource: BookshelfItem, scope: 'all' | 'selected' = 'all') => {
  setHostContext({
    cloudSyncSettings: { bookSyncScope: scope },
  } as never)
  return mount(MarkAsMenuContent, {
    props: { resources: [resource] },
  })
}

describe('MarkAsMenuContent sync actions', () => {
  afterEach(() => {
    setHostContext(undefined as never)
  })

  it('offers “sync this book” first when the scope is selected books', () => {
    const wrapper = mountMenu(book(), 'selected')
    expect(wrapper.find('[data-id="bookshelf-mark-sync"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="bookshelf-mark-no-sync"]').exists()).toBe(false)
  })

  it('offers “don’t sync this book” first when the scope is all books', () => {
    const wrapper = mountMenu(book(), 'all')
    expect(wrapper.find('[data-id="bookshelf-mark-sync"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-mark-no-sync"]').exists()).toBe(true)
  })

  it('toggles the opposite action after an explicit mark', () => {
    const optedIn = mountMenu(book({ allowSync: true }), 'selected')
    expect(optedIn.find('[data-id="bookshelf-mark-sync"]').exists()).toBe(false)
    expect(optedIn.find('[data-id="bookshelf-mark-no-sync"]').exists()).toBe(true)
    optedIn.unmount()

    const optedOut = mountMenu(book({ allowSync: false }), 'all')
    expect(optedOut.find('[data-id="bookshelf-mark-sync"]').exists()).toBe(true)
    expect(optedOut.find('[data-id="bookshelf-mark-no-sync"]').exists()).toBe(false)
  })

  it('asks the parent to confirm before stopping sync', async () => {
    const wrapper = mountMenu(book({ allowSync: true, remoteResourceId: 'oss-9', size: 250 }))
    await wrapper.get('[data-id="bookshelf-mark-no-sync"]').trigger('click')
    expect(wrapper.emitted('setAllowSync')).toBeUndefined()
    expect(wrapper.emitted('requestDisableSync')).toEqual([[]])
  })
})
