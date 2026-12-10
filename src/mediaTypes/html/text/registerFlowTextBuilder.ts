import type { IFileParser } from '@foxycape/core/kernal'
import type { ISpineTextsFileStore } from '@/services/texts/ISpineTextsFileStore'
import { registerTextBuilderFactory } from '@/services/texts/getTextBuilder'
import { FlowTextBuilder } from './FlowTextBuilder'

let spineTextsFileStore: ISpineTextsFileStore | undefined

const createFlowTextBuilder = (fileParser: IFileParser) => new FlowTextBuilder(fileParser, spineTextsFileStore)

let registered = false

export const registerFlowTextBuilder = (store?: ISpineTextsFileStore) => {
  if (store) {
    spineTextsFileStore = store
  }
  if (registered) {
    return
  }
  registered = true
  registerTextBuilderFactory(createFlowTextBuilder, { fallback: true })
}
