import { asCustomHtmlOptions } from '@/mediaTypes/html/CustomHtmlOptions'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import { registerFormatSettingsPersister } from '@/storage/bindFormatSettings'
import { asReaderThemeProvider } from '@/theme'
import { diffFlowFormat, FlowFormatStore } from './flowFormat'

let registered = false

export const registerHtmlFormatSettings = () => {
  if (registered) {
    return
  }
  registered = true
  registerFormatSettingsPersister({
    supports: (reader) => isHtmlRenderer(reader.getRenderer()),
    shouldPersistLayout: () => true,
    persist: async (reader, storage) => {
      const renderer = reader.getRenderer()
      if (!isHtmlRenderer(renderer)) {
        return
      }
      const provider = asReaderThemeProvider(await reader.services.get('themeProvider'))
      const htmlOptions = asCustomHtmlOptions(renderer.htmlOptions)
      const record = diffFlowFormat(
        htmlOptions,
        renderer.styleProvider.getCurrentVariables(),
        undefined,
        provider?.getContentTextColorAlpha(),
      )
      const store = new FlowFormatStore(storage)
      await store.saveFlowFormat(record)
      await store.saveBookFlowFormat(reader.context?.id, {
        writingMode: htmlOptions.writingMode,
        direction: htmlOptions.direction,
      })
    },
  })
}
