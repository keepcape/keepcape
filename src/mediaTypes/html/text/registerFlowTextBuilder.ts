import type { IFileParser } from '@foxycape/core/kernal'
import { registerTextBuilderFactory } from '@/services/texts/getTextBuilder'
import { FlowTextBuilder } from './FlowTextBuilder'

const createFlowTextBuilder = (fileParser: IFileParser) => new FlowTextBuilder(fileParser)

let registered = false

export const registerFlowTextBuilder = () => {
  if (registered) {
    return
  }
  registered = true
  registerTextBuilderFactory(createFlowTextBuilder, { fallback: true })
}
