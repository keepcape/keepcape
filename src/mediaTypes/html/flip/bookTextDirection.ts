import { type Reader } from '@foxycape/core/kernal'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import {
  resolveUiTextDirection,
  type BookTextDirection,
} from '@/reader-api/textDirection'

export {
  BOOK_LAYOUT_DIR_KEY,
  BOOK_TEXT_DIR_KEY,
  resolveElementTextDirection,
  resolveUiTextDirection,
  type BookTextDirection,
} from '@/reader-api/textDirection'

export const resolveBookTextDirection = (
  reader: Reader | null | undefined,
): BookTextDirection => {
  const renderer = reader?.getRenderer() as IHtmlRenderer
  if (!isHtmlRenderer(renderer)) {
    return 'ltr'
  }
  return renderer.direction === 'rtl' ? 'rtl' : 'ltr'
}

/** Menus follow the UI direction unless the book itself is explicitly RTL. */
export const resolveReaderChromeDirection = (
  reader: Reader | null | undefined,
): BookTextDirection =>
  resolveBookTextDirection(reader) === 'rtl' ? 'rtl' : resolveUiTextDirection()
