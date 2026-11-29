import { computed, inject, nextTick, ref, toValue, type MaybeRefOrGetter } from 'vue'
import {
  BOOK_TEXT_DIR_KEY,
  resolveElementTextDirection,
} from '@/components/reader-chrome/textDirection'
import { findReaderRoot } from './findReaderRoot'
import { overlayMenuInlineEnd, positionOverlayMenu } from './positionOverlayMenu'

type OverlayMenuStyle = Record<string, string>

type PositionReaderOverlayMenuOptions = {
  gap?: number
  maxHeight?: number
  preferAbove?: boolean
  zIndex?: string
}

export const placeMenuAtTriggerStart = (
  style: OverlayMenuStyle,
  trigger: HTMLElement,
  root: HTMLElement,
  menuWidth: number,
  rtl: boolean,
): OverlayMenuStyle => {
  const triggerRect = trigger.getBoundingClientRect()
  const rootRect = root.getBoundingClientRect()
  const start = Math.max(
    0,
    rtl ? rootRect.right - triggerRect.right : triggerRect.left - rootRect.left,
  )
  const maxStart = Math.max(0, rootRect.width - menuWidth)
  return {
    ...style,
    insetInlineEnd: 'auto',
    insetInlineStart: `${Math.min(start, maxStart)}px`,
  }
}

export const popFromTriggerClass = (above: boolean, align: 'start' | 'end' | 'center' = 'end') => {
  if (align === 'center') {
    return above ? 'pop-scale pop-origin-bottom' : 'pop-scale pop-origin-top'
  }
  return `pop-scale pop-origin-${above ? 'bottom' : 'top'}-${align}`
}

export const useReaderOverlayMenu = (triggerSource: MaybeRefOrGetter<HTMLElement | null>) => {
  const bookTextDir = inject(BOOK_TEXT_DIR_KEY, null)
  const menuEl = ref<HTMLElement | null>(null)
  const menuStyle = ref<OverlayMenuStyle>({})
  const menuAbove = ref(false)
  const triggerEl = computed(() => toValue(triggerSource))
  const rootEl = computed(() => findReaderRoot(triggerEl.value))
  const triggerDir = computed(
    () => bookTextDir?.value ?? resolveElementTextDirection(triggerEl.value),
  )

  const positionMenu = (options?: PositionReaderOverlayMenuOptions) => {
    const trigger = triggerEl.value
    const root = rootEl.value
    if (!trigger || !root) {
      return
    }
    const placed = positionOverlayMenu({
      trigger,
      root,
      menuHeight: menuEl.value?.offsetHeight,
      gap: options?.gap ?? 4,
      maxHeight: options?.maxHeight,
      preferAbove: options?.preferAbove,
    })
    menuAbove.value = placed.openAbove
    menuStyle.value = {
      position: 'absolute',
      top: placed.top,
      insetInlineEnd: `${overlayMenuInlineEnd(trigger, root, triggerDir.value === 'rtl')}px`,
      maxHeight: placed.maxHeight,
      zIndex: options?.zIndex ?? '80',
    }
    return placed
  }

  const syncMenuPosition = async (options?: PositionReaderOverlayMenuOptions) => {
    await nextTick()
    positionMenu(options)
    await nextTick()
    positionMenu(options)
  }

  return {
    menuEl,
    menuStyle,
    menuAbove,
    rootEl,
    triggerDir,
    positionMenu,
    syncMenuPosition,
  }
}
