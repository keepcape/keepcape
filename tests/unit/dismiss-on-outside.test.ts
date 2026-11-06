import { defineComponent, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDismissOnOutside } from '@/composables/useDismissOnOutside'

const Host = defineComponent({
  setup() {
    const isOpen = ref(true)
    const opened = ref(0)
    useDismissOnOutside({
      isOpen,
      getRoots: () => [document.querySelector<HTMLElement>('[data-id="menu"]')],
      onDismiss: () => {
        isOpen.value = false
      },
      swallowFollowingClick: true,
    })
    return { isOpen, opened }
  },
  template: `
    <div>
      <div data-id="menu">
        <button type="button" data-id="menu-item" @click="opened += 1">item</button>
      </div>
      <button type="button" data-id="book" @click="opened += 1">book</button>
    </div>
  `,
})

const pointer = (type: 'pointerdown' | 'pointerup' | 'pointercancel', target: Element) => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true }))
}

const click = (target: Element) => {
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
}

describe('useDismissOnOutside swallowFollowingClick', () => {
  afterEach(() => {
    vi.useRealTimers()
    document.body.replaceChildren()
  })

  it('closes on an outside press and swallows the click from that gesture', () => {
    const wrapper = mount(Host, { attachTo: document.body })
    const book = wrapper.get('[data-id="book"]').element
    pointer('pointerdown', book)
    expect(wrapper.vm.isOpen).toBe(false)
    click(book)
    expect(wrapper.vm.opened).toBe(0)
    wrapper.unmount()
  })

  it('lets a later click through after a drag that never clicked', async () => {
    vi.useFakeTimers()
    const wrapper = mount(Host, { attachTo: document.body })
    const book = wrapper.get('[data-id="book"]').element
    pointer('pointerdown', book)
    pointer('pointerup', book)
    await vi.advanceTimersByTimeAsync(0)
    wrapper.vm.isOpen = true
    click(book)
    expect(wrapper.vm.opened).toBe(1)
    wrapper.unmount()
  })

  it('does not swallow a click inside the menu', () => {
    const wrapper = mount(Host, { attachTo: document.body })
    const item = wrapper.get('[data-id="menu-item"]').element
    pointer('pointerdown', item)
    expect(wrapper.vm.isOpen).toBe(true)
    click(item)
    expect(wrapper.vm.opened).toBe(1)
    wrapper.unmount()
  })
})
