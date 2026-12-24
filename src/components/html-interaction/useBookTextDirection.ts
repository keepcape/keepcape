import { EventNames, type Reader } from '@foxycape/core/kernal'
import {
  onBeforeUnmount,
  ref,
  toValue,
  watch,
  type MaybeRefOrGetter,
} from 'vue'
import { useLocale } from '@/i18n'
import {
  resolveBookTextDirection,
  resolveReaderChromeDirection,
} from '@/mediaTypes/html/flip/bookTextDirection'
import type { BookTextDirection } from '@/reader-api/textDirection'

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
