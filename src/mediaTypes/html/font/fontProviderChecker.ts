import type { IFontProvider } from '@foxycape/core/kernal'

type HtmlFontHost = {
  fontProvider: IFontProvider
}

export const hasFontProvider = (value: unknown): value is HtmlFontHost =>
  !!value && typeof (value as HtmlFontHost).fontProvider?.getCurrentFont === 'function'
