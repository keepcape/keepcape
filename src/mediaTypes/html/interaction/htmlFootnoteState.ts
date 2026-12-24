import type { Reader } from '@foxycape/core/kernal'
import type { FootnoteDetectResult } from '@/mediaTypes/html/detecter'

export type HtmlFootnoteBox = {
  get: () => FootnoteDetectResult | null
  set: (next: FootnoteDetectResult | null) => void
  subscribe: (listener: () => void) => () => void
}

const states = new WeakMap<Reader, HtmlFootnoteBox>()

export const htmlFootnoteState = (reader: Reader): HtmlFootnoteBox => {
  let current = states.get(reader)
  if (!current) {
    let value: FootnoteDetectResult | null = null
    const listeners = new Set<() => void>()
    current = {
      get: () => value,
      set: (next) => {
        value = next
        for (const listener of listeners) {
          listener()
        }
      },
      subscribe: (listener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
    }
    states.set(reader, current)
  }
  return current
}

export const closeHtmlFootnote = (reader: Reader) => {
  htmlFootnoteState(reader).set(null)
}
