import type { FileLocation } from '@foxycape/core/kernal'

export type FootnoteDetectResult = {
  element?: Element
  isFootnote?: boolean
  footnote?: string
  footnoteIsVisible?: boolean
  targetHref?: string | null
}

export type LinkDetectResult = {
  isExternal?: boolean
  url?: string
  location?: FileLocation
}
