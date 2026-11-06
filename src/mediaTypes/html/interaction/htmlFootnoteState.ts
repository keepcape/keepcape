import type { Reader } from '@foxycape/core/kernal'
import { ref, type Ref } from 'vue'
import type { FootnoteDetectResult } from '@/mediaTypes/html/detecter'

const states = new WeakMap<Reader, Ref<FootnoteDetectResult | null>>()

export const htmlFootnoteState = (reader: Reader) => {
  let current = states.get(reader)
  if (!current) {
    current = ref(null)
    states.set(reader, current)
  }
  return current
}

export const closeHtmlFootnote = (reader: Reader) => {
  const current = states.get(reader)
  if (current) {
    current.value = null
  }
}
