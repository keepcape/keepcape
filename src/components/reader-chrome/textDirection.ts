import { computed, type InjectionKey, type Ref } from 'vue'
import { useLocale } from '@/i18n'

export type BookTextDirection = 'ltr' | 'rtl'

/** Menu direction: UI direction, unless the book itself is RTL. */
export const BOOK_TEXT_DIR_KEY = Symbol('bookTextDir') as InjectionKey<Ref<BookTextDirection>>

/** Book writing direction used by the reading layout. */
export const BOOK_LAYOUT_DIR_KEY = Symbol('bookLayoutDir') as InjectionKey<Ref<BookTextDirection>>

export const resolveElementTextDirection = (
  element: Element | null | undefined,
): BookTextDirection =>
  element && getComputedStyle(element).direction === 'rtl' ? 'rtl' : 'ltr'

export const resolveUiTextDirection = (): BookTextDirection => {
  if (typeof document === 'undefined') {
    return 'ltr'
  }
  return document.documentElement.getAttribute('dir')?.toLowerCase() === 'rtl' ? 'rtl' : 'ltr'
}

export const useUiTextDirection = () => {
  const { language } = useLocale()
  return computed(() => {
    void language.value
    return resolveUiTextDirection()
  })
}
