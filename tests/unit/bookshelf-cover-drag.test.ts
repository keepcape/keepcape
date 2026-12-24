import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SegmentSummaryGeneratorContextDeps } from '@/ai/summary/useSegmentSummaryGenerator'
import ResourceItem from '@/components/bookshelf/ResourceItem.vue'
import type { BookshelfItem } from '@/bookshelf/types'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { setHostContext } from '@/hostContext'

const summaryDeps = {} as SegmentSummaryGeneratorContextDeps
const COVER = 'data:image/jpeg;base64,abc'

const createItem = (): BookshelfItem => ({
  id: 1,
  simpleId: 'simple-1',
  fileName: 'book.epub',
  title: 'Book',
  extension: '.epub',
})

const mountItem = (coverSrc = COVER) => {
  setHostContext({
    baseUrl: 'http://localhost/',
    services: { googleDrive: {}, collectedImage: {}, saveImage: {} },
  } as never)
  const pinia = createPinia()
  setActivePinia(pinia)
  const bookshelf = useBookshelfStore()
  vi.spyOn(bookshelf, 'prepareCover').mockImplementation(() => undefined)
  vi.spyOn(bookshelf, 'coverSrc').mockReturnValue(coverSrc)
  return mount(ResourceItem, {
    props: { summaryDeps, resource: createItem() },
    global: { plugins: [pinia] },
  })
}

describe('bookshelf cover drag', () => {
  afterEach(() => {
    setHostContext(undefined as never)
  })

  it('disables native dragging on the cover image', () => {
    const wrapper = mountItem()
    const img = wrapper.get('img')
    expect(img.attributes('draggable')).toBe('false')
    expect(img.classes()).toContain('[-webkit-user-drag:none]')
  })

  it('cancels dragstart so dropping a cover cannot replace the page', async () => {
    const wrapper = mountItem()
    const event = new Event('dragstart', { bubbles: true, cancelable: true })
    wrapper.element.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })
})
