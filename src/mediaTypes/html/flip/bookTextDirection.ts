import { EventNames, type Reader } from '@foxycape/core/kernal'
import {
  onBeforeUnmount,
  ref,
  toValue,
  watch,
  type MaybeRefOrGetter,
} from 'vue'
import { useLocale } from '@/i18n'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import {
  resolveUiTextDirection,
  type BookTextDirection,
} from '@/components/reader-chrome/textDirection'

export {
  BOOK_LAYOUT_DIR_KEY,
  BOOK_TEXT_DIR_KEY,
  resolveElementTextDirection,
  resolveUiTextDirection,
  type BookTextDirection,
} from '@/components/reader-chrome/textDirection'

export const resolveBookTextDirection = (
  reader: Reader | null | undefined,
): BookTextDirection => {
  const renderer = reader?.getRenderer() as IHtmlRenderer
  if (!isHtmlRenderer(renderer)) {
    return 'ltr'
  }
  return renderer.direction === 'rtl' ? 'rtl' : 'ltr'
}

export const useBookTextDirection = (
  readerSource: MaybeRefOrGetter<Reader | null | undefined>,
) => {
  const dir = ref<BookTextDirection>('ltr')
  let unbind: (() => void) | undefined

  const sync = () => {
    dir.value = resolveBookTextDirection(toValue(readerSource))
  }

  const bind = (reader: Reader | null | undefined) => {
    unbind?.()
    unbind = undefined
    sync()
    if (!reader?.events) {
      return
    }
    reader.events.on(EventNames.LayoutChange, sync)
    reader.events.on(EventNames.RendererLoad, sync)
    unbind = () => {
      reader.events.off(EventNames.LayoutChange, sync)
      reader.events.off(EventNames.RendererLoad, sync)
    }
  }

  watch(() => toValue(readerSource), bind, { immediate: true })
  onBeforeUnmount(() => {
    unbind?.()
  })
  return dir
}

/** Menus follow the UI direction unless the book itself is explicitly RTL. */
export const resolveReaderChromeDirection = (
  reader: Reader | null | undefined,
): BookTextDirection =>
  resolveBookTextDirection(reader) === 'rtl' ? 'rtl' : resolveUiTextDirection()

export const useReaderChromeDirection = (
  readerSource: MaybeRefOrGetter<Reader | null | undefined>,
) => {
  const { language } = useLocale()
  const dir = ref<BookTextDirection>('ltr')
  let unbind: (() => void) | undefined

  const sync = () => {
    void language.value
    dir.value = resolveReaderChromeDirection(toValue(readerSource))
  }

  const bind = (reader: Reader | null | undefined) => {
    unbind?.()
    unbind = undefined
    sync()
    if (!reader?.events) {
      return
    }
    reader.events.on(EventNames.LayoutChange, sync)
    reader.events.on(EventNames.RendererLoad, sync)
    unbind = () => {
      reader.events.off(EventNames.LayoutChange, sync)
      reader.events.off(EventNames.RendererLoad, sync)
    }
  }

  watch(() => toValue(readerSource), bind, { immediate: true })
  watch(language, sync)
  onBeforeUnmount(() => {
    unbind?.()
  })
  return dir
}
