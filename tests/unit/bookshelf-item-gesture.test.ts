import { nextTick } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SegmentSummaryGeneratorContextDeps } from '@/ai/summary/useSegmentSummaryGenerator'
import ResourceDetail from '@/components/bookshelf/ResourceDetail.vue'
import ResourceItem from '@/components/bookshelf/ResourceItem.vue'
import { useResumeHookStore } from '@/stores/useResumeHookStore'
import type { BookshelfItem } from '@/bookshelf/types'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { setHostContext } from '@/hostContext'

const summaryDeps = {} as SegmentSummaryGeneratorContextDeps

const setShelfHost = () => {
  setHostContext({
    baseUrl: 'http://localhost/',
    services: { googleDrive: {}, collectedImage: {}, saveImage: {} },
  } as never)
}

const createItem = (): BookshelfItem => ({
  id: 1,
  simpleId: 'simple-1',
  fileName: 'book.epub',
  title: 'Book',
  extension: '.epub',
  progress: 0.42,
})

const mountItem = () => {
  setShelfHost()
  const pinia = createPinia()
  setActivePinia(pinia)
  const bookshelf = useBookshelfStore()
  vi.spyOn(bookshelf, 'prepareCover').mockImplementation(() => undefined)
  vi.spyOn(bookshelf, 'coverSrc').mockReturnValue('')
  const wrapper = mount(ResourceItem, {
    props: { summaryDeps, resource: createItem() },
    global: { plugins: [pinia] },
  })
  return { wrapper, bookshelf }
}

const touchPointer = (type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', x: number, y: number) =>
  new PointerEvent(type, {
    bubbles: true,
    pointerType: 'touch',
    button: 0,
    clientX: x,
    clientY: y,
    pointerId: 1,
  })

const progressCell = (wrapper: VueWrapper) =>
  wrapper.findAll('div').find((node) => node.text() === '42.00%')

describe('bookshelf item gestures', () => {
  afterEach(() => {
    vi.useRealTimers()
    setHostContext(undefined as never)
  })

  it('opens the book when the title, cover, or progress cell is clicked', async () => {
    const { wrapper } = mountItem()
    const title = wrapper.findAll('div').find((node) => node.text() === 'Book')
    expect(title).toBeTruthy()
    await title!.trigger('click')
    await wrapper.get('img').trigger('click')
    const cell = progressCell(wrapper)
    expect(cell).toBeTruthy()
    expect(cell!.classes()).toContain('[@media(hover:none)]:col-start-1')
    expect(cell!.classes()).toContain('[@media(hover:none)]:justify-between')
    expect(wrapper.get('[data-id="bookshelf-item-author"]').classes()).toContain('[@media(hover:none)]:hidden')
    cell!.element.dispatchEvent(touchPointer('pointerdown', 8, 8))
    window.dispatchEvent(touchPointer('pointerup', 8, 8))
    await cell!.trigger('click')
    cell!.element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 0 }))
    await cell!.trigger('click')
    expect(wrapper.emitted('open')).toHaveLength(4)
    expect(wrapper.emitted('detail')).toBeUndefined()
    wrapper.unmount()
  })

  it('opens the hook from a cover sparkle and keeps the author under the title', async () => {
    setShelfHost()
    const pinia = createPinia()
    setActivePinia(pinia)
    const bookshelf = useBookshelfStore()
    const resumeHook = useResumeHookStore()
    vi.spyOn(bookshelf, 'prepareCover').mockImplementation(() => undefined)
    vi.spyOn(bookshelf, 'coverSrc').mockReturnValue('')
    vi.spyOn(resumeHook, 'ensure').mockResolvedValue(undefined)
    const hookText = 'The harbor lights go out before the tide turns'
    resumeHook.hooks = {
      'simple-1': {
        recap: 'Last night on the dock',
        hook: hookText,
        endedAt: Date.now() - 25 * 60 * 60 * 1000,
        locationKey: 'loc',
      },
    }
    const wrapper = mount(ResourceItem, {
      props: { summaryDeps, resource: { ...createItem(), author: 'Ada' }, isHookSpotlight: true },
      global: { plugins: [pinia] },
    })
    const spark = wrapper.get('[data-id="bookshelf-item-resume-hook"]')
    expect(spark.classes()).toContain('bottom-1')
    expect(spark.classes()).toContain('end-1')
    expect(spark.classes()).not.toContain('bg-gradient-to-t')
    expect(spark.classes()).not.toContain('line-clamp-2')
    expect(spark.text()).not.toContain(hookText)
    expect(spark.element.parentElement?.classList.contains('overflow-hidden')).toBe(true)
    const hint = wrapper.get('[data-id="bookshelf-item-resume-hook-hint"]')
    expect(hint.text()).toBe(hookText)
    expect(hint.classes()).toContain('hidden')
    expect(hint.classes()).toContain('[@media(hover:hover)]:peer-hover:block')
    expect(wrapper.get('[data-id="bookshelf-item-author"]').text()).toBe('Ada')
    await spark.trigger('click')
    expect(wrapper.emitted('hook')).toHaveLength(1)
    expect(wrapper.emitted('open')).toBeUndefined()
    await wrapper.setProps({ isEditing: true })
    expect(wrapper.find('[data-id="bookshelf-item-resume-hook"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps the cover clean when another book owns the hook spotlight', () => {
    setShelfHost()
    const pinia = createPinia()
    setActivePinia(pinia)
    const bookshelf = useBookshelfStore()
    const resumeHook = useResumeHookStore()
    vi.spyOn(bookshelf, 'prepareCover').mockImplementation(() => undefined)
    vi.spyOn(bookshelf, 'coverSrc').mockReturnValue('')
    vi.spyOn(resumeHook, 'ensure').mockResolvedValue(undefined)
    resumeHook.hooks = {
      'simple-1': {
        recap: 'Last night on the dock',
        hook: 'The harbor lights go out before the tide turns',
        endedAt: Date.now() - 25 * 60 * 60 * 1000,
        locationKey: 'loc',
      },
    }
    const wrapper = mount(ResourceItem, {
      props: { summaryDeps, resource: createItem(), isHookSpotlight: false },
      global: { plugins: [pinia] },
    })
    expect(wrapper.find('[data-id="bookshelf-item-resume-hook"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-item-resume-hook-hint"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('The harbor lights go out before the tide turns')
    wrapper.unmount()
  })

  it('shows the list hook as an icon beside progress only for the spotlight book', async () => {
    setShelfHost()
    const pinia = createPinia()
    setActivePinia(pinia)
    const bookshelf = useBookshelfStore()
    const resumeHook = useResumeHookStore()
    vi.spyOn(bookshelf, 'prepareCover').mockImplementation(() => undefined)
    vi.spyOn(bookshelf, 'coverSrc').mockReturnValue('')
    vi.spyOn(resumeHook, 'ensure').mockResolvedValue(undefined)
    const hookText = 'The harbor lights go out before the tide turns'
    resumeHook.hooks = {
      'simple-1': {
        recap: 'Last night on the dock',
        hook: hookText,
        endedAt: Date.now() - 25 * 60 * 60 * 1000,
        locationKey: 'loc',
      },
    }
    const wrapper = mount(ResourceItem, {
      props: { summaryDeps, mode: 'list', resource: createItem(), isHookSpotlight: true },
      global: { plugins: [pinia] },
    })
    const spark = wrapper.get('[data-id="bookshelf-item-resume-hook"]')
    expect(spark.classes()).not.toContain('absolute')
    expect(spark.text()).not.toContain(hookText)
    expect(wrapper.text()).not.toContain('Up next')
    expect(wrapper.get('[data-id="bookshelf-item-resume-hook-hint"]').text()).toBe(hookText)
    const progress = wrapper.findAll('span').find((node) => node.text() === '42.00%')
    expect(progress?.element.previousElementSibling?.getAttribute('data-id')).toBe(
      'bookshelf-item-resume-hook-hint',
    )
    await spark.trigger('click')
    expect(wrapper.emitted('hook')).toHaveLength(1)
    expect(wrapper.emitted('open')).toBeUndefined()
    await wrapper.setProps({ isHookSpotlight: false })
    expect(wrapper.find('[data-id="bookshelf-item-resume-hook"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('puts list progress to the left of the author on touch', () => {
    setShelfHost()
    const pinia = createPinia()
    setActivePinia(pinia)
    const bookshelf = useBookshelfStore()
    vi.spyOn(bookshelf, 'prepareCover').mockImplementation(() => undefined)
    vi.spyOn(bookshelf, 'coverSrc').mockReturnValue('')
    const wrapper = mount(ResourceItem, {
      props: {
        summaryDeps,
        mode: 'list',
        resource: { ...createItem(), author: 'Hemingway' },
      },
      global: { plugins: [pinia] },
    })
    const author = wrapper.get('[data-id="bookshelf-item-author"]')
    const lines = author.findAll('span')
    expect(lines[0].text()).toBe('Hemingway')
    expect(lines[0].classes()).toContain('[@media(hover:none)]:hidden')
    expect(lines[1].text()).toBe('42.00% · Hemingway')
    expect(lines[1].classes()).toContain('[@media(hover:hover)]:hidden')
    const progress = wrapper.findAll('span').find((node) => node.text() === '42.00%')
    expect(progress?.classes()).toContain('[@media(hover:none)]:hidden')
    wrapper.unmount()
  })

  it('keeps list progress on its own author line when the book has no author', () => {
    setShelfHost()
    const pinia = createPinia()
    setActivePinia(pinia)
    const bookshelf = useBookshelfStore()
    vi.spyOn(bookshelf, 'prepareCover').mockImplementation(() => undefined)
    vi.spyOn(bookshelf, 'coverSrc').mockReturnValue('')
    const wrapper = mount(ResourceItem, {
      props: { summaryDeps, mode: 'list', resource: createItem() },
      global: { plugins: [pinia] },
    })
    const line = wrapper.get('[data-id="bookshelf-item-author"]')
    expect(line.text()).toBe('42.00%')
    expect(line.classes()).toContain('[@media(hover:hover)]:hidden')
    const progress = wrapper.findAll('span').find((node) => node.text() === '42.00%')
    expect(progress?.classes()).toContain('[@media(hover:none)]:hidden')
    wrapper.unmount()
  })

  it('keeps the more button visible to touch and opens the menu instead of the book', async () => {
    const { wrapper } = mountItem()
    const more = wrapper.get('[data-id="resource-more-1"]')
    expect(more.classes()).toContain('[@media(hover:hover)]:opacity-0')
    expect(more.classes()).toContain('[@media(hover:hover)]:pointer-events-none')
    expect(more.classes()).not.toContain('opacity-0')
    expect(more.classes()).not.toContain('pointer-events-none')
    await more.trigger('click')
    expect(wrapper.emitted('actions')).toHaveLength(1)
    expect(wrapper.emitted('open')).toBeUndefined()
    expect(wrapper.emitted('detail')).toBeUndefined()
    wrapper.unmount()
  })

  it('shrinks at 160ms and enters multi-select at 450ms', async () => {
    vi.useFakeTimers()
    const { wrapper, bookshelf } = mountItem()
    const article = wrapper.get('article')
    article.element.dispatchEvent(touchPointer('pointerdown', 12, 12))
    await vi.advanceTimersByTimeAsync(160)
    expect(article.classes()).toContain('scale-[0.96]')
    await vi.advanceTimersByTimeAsync(290)
    expect(bookshelf.isEditing).toBe(true)
    expect(bookshelf.isSelected(createItem())).toBe(true)
    expect(article.classes()).not.toContain('scale-[0.96]')
    article.element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(wrapper.emitted('open')).toBeUndefined()
    expect(wrapper.emitted('detail')).toBeUndefined()
    wrapper.unmount()
  })

  it('cancels the press when the finger moves more than 10px', async () => {
    vi.useFakeTimers()
    const { wrapper, bookshelf } = mountItem()
    wrapper.get('article').element.dispatchEvent(touchPointer('pointerdown', 10, 10))
    await vi.advanceTimersByTimeAsync(160)
    window.dispatchEvent(touchPointer('pointermove', 28, 10))
    await nextTick()
    expect(wrapper.get('article').classes()).not.toContain('scale-[0.96]')
    await vi.advanceTimersByTimeAsync(400)
    expect(bookshelf.isEditing).toBe(false)
    wrapper.unmount()
  })

  it('releases before 450ms without entering multi-select', async () => {
    vi.useFakeTimers()
    const { wrapper, bookshelf } = mountItem()
    wrapper.get('article').element.dispatchEvent(touchPointer('pointerdown', 10, 10))
    await vi.advanceTimersByTimeAsync(200)
    window.dispatchEvent(touchPointer('pointerup', 10, 10))
    await nextTick()
    expect(wrapper.get('article').classes()).not.toContain('scale-[0.96]')
    await vi.advanceTimersByTimeAsync(400)
    expect(bookshelf.isEditing).toBe(false)
    wrapper.unmount()
  })
})

describe('resource detail actions', () => {
  afterEach(() => {
    setHostContext(undefined as never)
  })

  it('shows sync status, change cover, edit, and move', async () => {
    setShelfHost()
    const pinia = createPinia()
    setActivePinia(pinia)
    const bookshelf = useBookshelfStore()
    vi.spyOn(bookshelf, 'prepareCover').mockImplementation(() => undefined)
    vi.spyOn(bookshelf, 'coverSrc').mockReturnValue('')
    vi.spyOn(bookshelf, 'loadFullResource').mockResolvedValue(undefined)
    const wrapper = mount(ResourceDetail, {
      props: { summaryDeps, resource: createItem() },
      global: { plugins: [pinia] },
    })
    await nextTick()
    expect(wrapper.find('[data-id="resource-detail-cover-unsynced"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="resource-detail-change-cover"]').exists()).toBe(true)
    await wrapper.get('[data-id="resource-detail-edit-title"]').trigger('click')
    expect(wrapper.emitted('edit')).toHaveLength(1)
    await wrapper.get('[data-id="resource-detail-move"]').trigger('click')
    expect(wrapper.emitted('move')).toHaveLength(1)
    wrapper.unmount()
  })
})
