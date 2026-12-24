import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, defineComponent, nextTick, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { useUserRailSwipe } from '@/components/app-shell/useUserRailSwipe'
import { clearShelfSwipeClaim, markShelfSwipeClaim, shelfClaimsNextSwipe } from '@/bookshelf/shelfSwipeClaim'
import {
  clampUserRailWidth,
  USER_RAIL_MAX_WIDTH,
  USER_RAIL_MIN_WIDTH,
  USER_RAIL_OVERLAY_MIN_WIDTH,
  USER_RAIL_PINNED_MIN_WIDTH,
  USER_RAIL_WIDTH,
} from '@/app-shell/userRail'
import {
  isRailSwipeBlockedTarget,
  railSwipeTranslateX,
  resolveRailSwipeProgress,
  shouldCommitRailOpen,
} from '@/app-shell/userRailSwipe'
import { useHomeShellStore } from '@/stores'

describe('user rail width', () => {
  it('clamps to the default range when shell width is unknown', () => {
    expect(clampUserRailWidth(Number.NaN)).toBe(USER_RAIL_WIDTH)
    expect(clampUserRailWidth(80)).toBe(USER_RAIL_PINNED_MIN_WIDTH)
    expect(clampUserRailWidth(800)).toBe(USER_RAIL_MAX_WIDTH)
    expect(clampUserRailWidth(320)).toBe(320)
  })

  it('uses a higher minimum width when the rail is floating', () => {
    expect(clampUserRailWidth(80, 0, USER_RAIL_OVERLAY_MIN_WIDTH)).toBe(USER_RAIL_OVERLAY_MIN_WIDTH)
    expect(clampUserRailWidth(180, 0, USER_RAIL_OVERLAY_MIN_WIDTH)).toBe(USER_RAIL_OVERLAY_MIN_WIDTH)
  })

  it('does not shrink below the pinned minimum even when the shell is narrow', () => {
    expect(clampUserRailWidth(80, 400)).toBe(USER_RAIL_PINNED_MIN_WIDTH)
    expect(clampUserRailWidth(400, 720, USER_RAIL_OVERLAY_MIN_WIDTH)).toBe(USER_RAIL_OVERLAY_MIN_WIDTH)
  })

  it('stores a clamped rail width', () => {
    setActivePinia(createPinia())
    const homeShell = useHomeShellStore()
    expect(homeShell.railWidth).toBe(USER_RAIL_WIDTH)
    homeShell.setRailWidth(320)
    expect(homeShell.railWidth).toBe(320)
    homeShell.setRailWidth(80)
    expect(homeShell.railWidth).toBe(USER_RAIL_MIN_WIDTH)
  })

  it('opens settings as a drilled surface on compact screens and a drawer on wide screens', () => {
    setActivePinia(createPinia())
    const homeShell = useHomeShellStore()
    homeShell.isWide = false
    homeShell.openRailOverlay()
    expect(homeShell.isRailOverlayOpen).toBe(false)
    expect(homeShell.mobileHomeTab).toBe('settings')
    expect(homeShell.isMobileDrilled).toBe(true)
    expect(homeShell.isRailVisible).toBe(true)
    homeShell.isWide = true
    expect(homeShell.isRailOverlayOpen).toBe(false)
    homeShell.openRailOverlay()
    expect(homeShell.homeDrawer).toBe('settings')
    expect(homeShell.isRailOverlayOpen).toBe(true)
    expect(homeShell.isRailOverlay).toBe(true)
    homeShell.closeRailOverlay()
    expect(homeShell.isRailOverlayOpen).toBe(false)
  })
})

describe('user rail swipe', () => {
  it('does not start an open swipe from layered overlays or fields', () => {
    const sheet = document.createElement('div')
    sheet.dataset.id = 'resource-action-sheet'
    const sheetChild = document.createElement('span')
    sheet.append(sheetChild)
    const input = document.createElement('input')
    const card = document.createElement('article')
    const folderTree = document.createElement('div')
    folderTree.dataset.id = 'bookshelf-folder-tree'
    const folderRow = document.createElement('button')
    folderTree.append(folderRow)
    expect(isRailSwipeBlockedTarget(sheetChild)).toBe(true)
    expect(isRailSwipeBlockedTarget(input)).toBe(true)
    expect(isRailSwipeBlockedTarget(folderRow)).toBe(true)
    expect(isRailSwipeBlockedTarget(card)).toBe(false)
  })

  it('yields an opening swipe while the shelf can still slide next', () => {
    expect(shelfClaimsNextSwipe('next', false)).toBe(true)
    expect(shelfClaimsNextSwipe('prev', false)).toBe(false)
    expect(shelfClaimsNextSwipe('next', true)).toBe(false)
    expect(shelfClaimsNextSwipe(undefined, false)).toBe(false)
  })

  it('does not open the rail when the shelf is sliding to the next page', async () => {
    const Harness = defineComponent({
      setup() {
        const shellRef = ref<HTMLElement | null>(null)
        const isOpen = ref(false)
        const swipe = useUserRailSwipe({
          shellRef,
          railWidth: computed(() => 320),
          isEnabled: computed(() => true),
          isOpen: computed(() => isOpen.value),
          onOpen: () => {
            isOpen.value = true
          },
          onClose: () => {
            isOpen.value = false
          },
        })
        return { shellRef, ...swipe }
      },
      template: `
        <div ref="shellRef">
          <button type="button" data-id="main" @pointerdown="onOpenPointerDown">main</button>
          <div v-if="isOverlayVisible" data-id="overlay" />
        </div>
      `,
    })
    const wrapper = mount(Harness)
    const main = wrapper.get('[data-id="main"]').element
    const point = (type: string, x: number) => {
      const event = new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: 'touch',
        clientX: x,
        clientY: 40,
      })
      if (type === 'pointerdown') {
        main.dispatchEvent(event)
        return
      }
      window.dispatchEvent(event)
    }

    try {
      markShelfSwipeClaim('next', false)
      point('pointerdown', 80)
      point('pointermove', 160)
      await nextTick()
      expect(wrapper.find('[data-id="overlay"]').exists()).toBe(false)

      clearShelfSwipeClaim()
      point('pointerdown', 80)
      point('pointermove', 160)
      await nextTick()
      expect(wrapper.find('[data-id="overlay"]').exists()).toBe(true)
    } finally {
      clearShelfSwipeClaim()
      wrapper.unmount()
    }
  })

  it('maps a right swipe to opening in LTR and a left swipe in RTL', () => {
    expect(resolveRailSwipeProgress(0, 150, 300, false)).toBe(0.5)
    expect(resolveRailSwipeProgress(1, -150, 300, false)).toBe(0.5)
    expect(resolveRailSwipeProgress(0, -150, 300, true)).toBe(0.5)
    expect(resolveRailSwipeProgress(1, 150, 300, true)).toBe(0.5)
  })

  it('slides the rail in from the start edge', () => {
    expect(railSwipeTranslateX(0, false)).toBe('-100%')
    expect(railSwipeTranslateX(1, false)).toBe('0%')
    expect(railSwipeTranslateX(0, true)).toBe('100%')
    expect(railSwipeTranslateX(1, true)).toBe('0%')
  })

  it('closes an end-edge rail toward the end', () => {
    expect(resolveRailSwipeProgress(1, 150, 300, false, 'end')).toBe(0.5)
    expect(resolveRailSwipeProgress(1, -150, 300, true, 'end')).toBe(0.5)
    expect(railSwipeTranslateX(0, false, 'end')).toBe('100%')
    expect(railSwipeTranslateX(1, false, 'end')).toBe('0%')
    expect(railSwipeTranslateX(0, true, 'end')).toBe('-100%')
    expect(railSwipeTranslateX(1, true, 'end')).toBe('0%')
  })

  it('closes an end-edge rail on a rightward touch drag', async () => {
    const Harness = defineComponent({
      setup() {
        const shellRef = ref<HTMLElement | null>(null)
        const isOpen = ref(true)
        const swipe = useUserRailSwipe({
          shellRef,
          railWidth: computed(() => 320),
          isEnabled: computed(() => true),
          edge: computed(() => 'end' as const),
          isOpen: computed(() => isOpen.value),
          onOpen: () => {
            isOpen.value = true
          },
          onClose: () => {
            isOpen.value = false
          },
        })
        return { shellRef, isOpen, ...swipe }
      },
      template: `
        <div ref="shellRef">
          <button type="button" data-id="panel" @pointerdown="onClosePointerDown">panel</button>
          <span v-if="isOpen" data-id="open" />
        </div>
      `,
    })
    const wrapper = mount(Harness)
    await nextTick()
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    })
    const panel = wrapper.get('[data-id="panel"]').element
    const point = (type: string, x: number) => {
      const event = new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: 'touch',
        clientX: x,
        clientY: 40,
      })
      if (type === 'pointerdown') {
        panel.dispatchEvent(event)
        return
      }
      window.dispatchEvent(event)
    }

    point('pointerdown', 80)
    point('pointermove', 200)
    point('pointerup', 200)
    await nextTick()
    expect(wrapper.find('[data-id="open"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('commits open from a flick or a quarter-width drag', () => {
    expect(
      shouldCommitRailOpen({
        progress: 40 / 300,
        startProgress: 0,
        railWidth: 300,
        durationMs: 80,
        mode: 'open',
      }),
    ).toBe(true)
    expect(
      shouldCommitRailOpen({
        progress: 0.3,
        startProgress: 0,
        railWidth: 300,
        durationMs: 800,
        mode: 'open',
      }),
    ).toBe(true)
    expect(
      shouldCommitRailOpen({
        progress: 0.2,
        startProgress: 0,
        railWidth: 300,
        durationMs: 800,
        mode: 'open',
      }),
    ).toBe(false)
  })

  it('drops the swipe click latch when the gesture does not produce a click', async () => {
    const Harness = defineComponent({
      setup() {
        const shellRef = ref<HTMLElement | null>(null)
        const isOpen = ref(true)
        const swipe = useUserRailSwipe({
          shellRef,
          railWidth: computed(() => 320),
          isEnabled: computed(() => true),
          isOpen: computed(() => isOpen.value),
          onOpen: () => {
            isOpen.value = true
          },
          onClose: () => {
            isOpen.value = false
          },
        })
        return { shellRef, ...swipe }
      },
      template: `
        <div ref="shellRef" data-id="shell" @click.capture="onRailClickCapture">
          <button type="button" data-id="panel" @pointerdown="onClosePointerDown">panel</button>
          <button type="button" data-id="toggle">toggle</button>
        </div>
      `,
    })
    const wrapper = mount(Harness)
    const panel = wrapper.get('[data-id="panel"]').element
    const toggle = wrapper.get('[data-id="toggle"]').element
    const point = (type: string, x: number) => {
      const event = new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: 'touch',
        clientX: x,
        clientY: 20,
      })
      if (type === 'pointerdown') {
        panel.dispatchEvent(event)
        return
      }
      window.dispatchEvent(event)
    }
    const clickToggle = () => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true })
      toggle.dispatchEvent(event)
      return event.defaultPrevented
    }

    point('pointerdown', 200)
    point('pointermove', 80)
    point('pointerup', 80)
    expect(clickToggle()).toBe(true)

    point('pointerdown', 200)
    point('pointermove', 80)
    point('pointerup', 80)
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
    expect(clickToggle()).toBe(false)
    wrapper.unmount()
  })

  it('commits close after a flick or a quarter-width drag', () => {
    expect(
      shouldCommitRailOpen({
        progress: 1 - 40 / 300,
        startProgress: 1,
        railWidth: 300,
        durationMs: 80,
        mode: 'close',
      }),
    ).toBe(false)
    expect(
      shouldCommitRailOpen({
        progress: 1 - 80 / 300,
        startProgress: 1,
        railWidth: 300,
        durationMs: 800,
        mode: 'close',
      }),
    ).toBe(false)
    expect(
      shouldCommitRailOpen({
        progress: 0.9,
        startProgress: 1,
        railWidth: 300,
        durationMs: 800,
        mode: 'close',
      }),
    ).toBe(true)
  })
})
