export { BaseTextBuilder } from './BaseTextBuilder'
export { getTextBuilder, registerTextBuilderFactory, resetTextBuilders } from './getTextBuilder'
export type { TextBuilderFactory, TextBuilderOptions } from './getTextBuilder'
export { deleteSpineTextsFile, toSpineTextsFilePath } from './spineTextFileCache'
export type {
  ITextBuilder,
  NavPointSection,
  SingleNavPointSection,
  SpineTextFormatOptions,
  SpineTextResult,
} from './ITextBuilder'
export { createSpineTextResult } from './ITextBuilder'
export { parseTextLocations, formatTextLocation, TEXT_LOCATION_PATTERN } from './textLocation'
export type { TextLocation } from './textLocation'
