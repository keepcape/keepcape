import type { Reader } from '@foxycape/core/kernal'
import { onBeforeUnmount, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import {
  closeHtmlFootnote,
  htmlFootnoteState,
} from '@/mediaTypes/html/interaction/htmlFootnoteState'
import type { FootnoteDetectResult } from '@/mediaTypes/html/detecter'

export const useHtmlFootnote = (
  readerSource: MaybeRefOrGetter<Reader | null | undefined>,
) => {
  const footnote = ref<FootnoteDetectResult | null>(null)
  let unsubscribe: (() => void) | undefined

  const sync = () => {
    const reader = toValue(readerSource)
    footnote.value = reader ? htmlFootnoteState(reader).get() : null
  }

  const bind = (reader: Reader | null | undefined) => {
    unsubscribe?.()
    unsubscribe = undefined
    sync()
    if (!reader) {
      return
    }
    unsubscribe = htmlFootnoteState(reader).subscribe(sync)
  }

  watch(() => toValue(readerSource), bind, { immediate: true })
  onBeforeUnmount(() => {
    unsubscribe?.()
  })

  const close = () => {
    const reader = toValue(readerSource)
    if (reader) {
      closeHtmlFootnote(reader)
    }
  }

  return {
    footnote,
    close,
  }
}
