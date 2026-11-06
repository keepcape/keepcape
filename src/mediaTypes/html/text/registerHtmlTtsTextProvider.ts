import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import { registerTtsTextProviderFactory } from '@/services/tts/providers/text/getTtsTextProvider'

let registered = false

export const registerHtmlTtsTextProvider = () => {
  if (registered) {
    return
  }
  registered = true
  registerTtsTextProviderFactory(async (reader, options) => {
    const renderer = reader.getRenderer()
    if (!isHtmlRenderer(renderer)) {
      return null
    }
    if (options?.fulltext) {
      const { FulltextHtmlTextProvider } = await import('@/mediaTypes/html/fulltext/FulltextHtmlTextProvider')
      return new FulltextHtmlTextProvider(renderer, options, options.fulltext)
    }
    const { HtmlTtsTextProvider } = await import('./HtmlTtsTextProvider')
    return new HtmlTtsTextProvider(renderer, options)
  })
}
