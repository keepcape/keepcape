import type { Direction, FlipMode, WritingMode } from '@foxycape/core/kernal'
import { ContentCssVariables } from '@foxycape/core/mediaTypes/html/renderer/style/ContentCssVariables'
import { CustomHtmlOptions } from '@/mediaTypes/html/CustomHtmlOptions'
import { FORMAT_SETTINGS_TABLE } from '@/storage/formatSettingsTable'
import type { IKVStorage } from '@/storage/IKVStorage'
import { patchResourceSettings, readResourceSettings, type ResourceSettingsIds } from '@/storage/resourceSettings'
import { pickContentTextColorAlpha } from '@/theme/content-text-color'
import { pickFormatThemeName } from '@/theme/theme-catalog'

export const FLOW_FORMAT_KEY = 'flowformat'

export const FLOW_FORMAT_OPTION_KEYS = [
  'flipMode',
  'columns',
  'autoColumns',
  'maxColumns',
  'maxScrollContentWidth',
  'maxColumnWidth',
  'enableAutoFitPageWidth',
  'contentsShadowMargin',
  'enableViewHtmlImages',
  'enableLocalFonts',
  'enableImageBrightness',
] as const satisfies readonly (keyof CustomHtmlOptions)[]

export const BOOK_FLOW_FORMAT_OPTION_KEYS = ['writingMode', 'direction'] as const satisfies readonly (keyof CustomHtmlOptions)[]

export type FlowFormatOptionKey = (typeof FLOW_FORMAT_OPTION_KEYS)[number]

export type BookFlowFormatOptionKey = (typeof BOOK_FLOW_FORMAT_OPTION_KEYS)[number]

export type FlowFormatOptionPatch = {
  flipMode?: FlipMode
  columns?: number
  autoColumns?: boolean
  maxColumns?: number
  maxScrollContentWidth?: number
  maxColumnWidth?: number
  enableAutoFitPageWidth?: boolean
  contentsShadowMargin?: number
  enableViewHtmlImages?: boolean
  enableLocalFonts?: boolean
  enableImageBrightness?: boolean
}

export type BookFlowFormatRecord = {
  writingMode?: WritingMode
  direction?: Direction
}

export type FlowFormatRecord = FlowFormatOptionPatch & {
  styles?: Record<string, string>
  themeName?: string
  contentTextColorAlpha?: number
}

export const FLOW_FORMAT_STYLE_KEYS = [
  ContentCssVariables.FontSize,
  ContentCssVariables.FontWeight,
  ContentCssVariables.TextLineHeight,
  ContentCssVariables.ParagraphMarginTop,
  ContentCssVariables.ParagraphMarginBottom,
  ContentCssVariables.TextAlign,
  ContentCssVariables.TextIndent,
] as const

const isEqual = (left: unknown, right: unknown) => Object.is(left, right)

export const toBookFlowFormatKey = (simpleId: string) => `book:${simpleId.trim()}`

export const pickFlowFormatOptions = (value?: FlowFormatRecord | null): FlowFormatOptionPatch => {
  if (!value) {
    return {}
  }
  const patch: FlowFormatOptionPatch = {}
  for (const key of FLOW_FORMAT_OPTION_KEYS) {
    const next = value[key]
    if (next !== undefined) {
      ;(patch as Record<string, unknown>)[key] = next
    }
  }
  return patch
}

export const pickBookFlowFormat = (value?: {
  writingMode?: string
  direction?: string
} | null): BookFlowFormatRecord => {
  if (!value) {
    return {}
  }
  const record: BookFlowFormatRecord = {}
  if (value.writingMode === 'vertical-rl' || value.writingMode === 'vertical-lr') {
    record.writingMode = value.writingMode
  }
  if (value.direction === 'ltr' || value.direction === 'rtl') {
    record.direction = value.direction
  }
  return record
}

export const pickFlowFormatStyles = (styles?: Record<string, string> | Map<string, string> | null) => {
  if (!styles) {
    return undefined
  }
  const entries = styles instanceof Map ? [...styles.entries()] : Object.entries(styles)
  const defaults = ContentCssVariables.getDefaultVariables()
  const next: Record<string, string> = {}
  for (const [key, value] of entries) {
    if (!(FLOW_FORMAT_STYLE_KEYS as readonly string[]).includes(key) || typeof value !== 'string') {
      continue
    }
    if (isEqual(value, defaults.get(key))) {
      continue
    }
    next[key] = value
  }
  return Object.keys(next).length > 0 ? next : undefined
}

export const isEmptyFlowFormat = (record?: FlowFormatRecord | null) => {
  if (!record) {
    return true
  }
  return (
    Object.keys(pickFlowFormatOptions(record)).length === 0
    && !pickFlowFormatStyles(record.styles)
    && !pickFormatThemeName(record.themeName)
    && pickContentTextColorAlpha(record.contentTextColorAlpha) === undefined
  )
}

export const isEmptyBookFlowFormat = (record?: BookFlowFormatRecord | null) => {
  const patch = pickBookFlowFormat(record)
  return patch.writingMode === undefined && patch.direction === undefined
}

export const isFlowFormatRecord = (value: unknown): value is FlowFormatRecord => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  return true
}

export const diffFlowFormat = (
  options: Partial<CustomHtmlOptions>,
  styles?: Record<string, string> | Map<string, string>,
  themeName?: string,
  contentTextColorAlpha?: number,
): FlowFormatRecord => {
  const defaults = new CustomHtmlOptions()
  const record: FlowFormatRecord = {}
  for (const key of FLOW_FORMAT_OPTION_KEYS) {
    const value = options[key]
    if (value === undefined || isEqual(value, defaults[key])) {
      continue
    }
    ;(record as Record<string, unknown>)[key] = value
  }
  const styleDiff = pickFlowFormatStyles(styles)
  if (styleDiff) {
    record.styles = styleDiff
  }
  const nextTheme = pickFormatThemeName(themeName)
  if (nextTheme) {
    record.themeName = nextTheme
  }
  const nextAlpha = pickContentTextColorAlpha(contentTextColorAlpha)
  if (nextAlpha !== undefined) {
    record.contentTextColorAlpha = nextAlpha
  }
  return record
}

export const applyFlowFormat = (stored?: FlowFormatRecord | null) => {
  const patch = pickFlowFormatOptions(stored)
  return {
    htmlOptions: Object.assign(new CustomHtmlOptions(), patch),
    styles: pickFlowFormatStyles(stored?.styles),
  }
}

export const diffBookFlowFormat = (
  options?: Partial<Pick<CustomHtmlOptions, BookFlowFormatOptionKey>> | null,
): BookFlowFormatRecord => {
  const defaults = new CustomHtmlOptions()
  const record: BookFlowFormatRecord = {}
  if (options?.writingMode !== undefined && !isEqual(options.writingMode, defaults.writingMode)) {
    record.writingMode = options.writingMode
  }
  if (options?.direction === 'ltr' || options?.direction === 'rtl') {
    record.direction = options.direction
  }
  return pickBookFlowFormat(record)
}

export const applyBookFlowFormat = (
  htmlOptions: CustomHtmlOptions,
  stored?: BookFlowFormatRecord | null,
) => {
  const defaults = new CustomHtmlOptions()
  const patch = pickBookFlowFormat(stored)
  htmlOptions.writingMode = patch.writingMode ?? defaults.writingMode
  if (patch.direction) {
    htmlOptions.direction = patch.direction
  } else {
    delete htmlOptions.direction
  }
  return htmlOptions
}

export class FlowFormatStore {
  constructor(private readonly storage: IKVStorage) {}

  async getFlowFormat(): Promise<FlowFormatRecord | undefined> {
    const stored = await this.storage.get<unknown>(FORMAT_SETTINGS_TABLE, FLOW_FORMAT_KEY)
    if (!isFlowFormatRecord(stored)) {
      return undefined
    }
    const record: FlowFormatRecord = {
      ...pickFlowFormatOptions(stored),
    }
    const styles = pickFlowFormatStyles(stored.styles)
    if (styles) {
      record.styles = styles
    }
    const themeName = pickFormatThemeName(stored.themeName)
    if (themeName) {
      record.themeName = themeName
    }
    const contentTextColorAlpha = pickContentTextColorAlpha(stored.contentTextColorAlpha)
    if (contentTextColorAlpha !== undefined) {
      record.contentTextColorAlpha = contentTextColorAlpha
    }
    return isEmptyFlowFormat(record) ? undefined : record
  }

  async saveFlowFormat(record: FlowFormatRecord): Promise<void> {
    const next = diffFlowFormat(
      record,
      record.styles,
      record.themeName,
      record.contentTextColorAlpha,
    )
    if (isEmptyFlowFormat(next)) {
      await this.storage.delete(FORMAT_SETTINGS_TABLE, FLOW_FORMAT_KEY)
      return
    }
    await this.storage.set(FORMAT_SETTINGS_TABLE, FLOW_FORMAT_KEY, next)
  }

  async getBookFlowFormat(ids?: string | ResourceSettingsIds): Promise<BookFlowFormatRecord | undefined> {
    const bookIds = typeof ids === 'string' ? { simpleId: ids } : ids
    if (!bookIds?.simpleId?.trim()) {
      return undefined
    }
    const stored = await readResourceSettings(this.storage, bookIds)
    if (!stored?.flow) {
      return undefined
    }
    const record = pickBookFlowFormat(stored.flow)
    return isEmptyBookFlowFormat(record) ? undefined : record
  }

  async saveBookFlowFormat(
    simpleId: string | undefined,
    record: BookFlowFormatRecord,
  ): Promise<void> {
    if (!simpleId?.trim()) {
      return
    }
    const next = diffBookFlowFormat(record)
    await patchResourceSettings(
      this.storage,
      { simpleId },
      'flow',
      isEmptyBookFlowFormat(next) ? undefined : next,
    )
  }

  async deleteBookFlowFormat(ids?: string | ResourceSettingsIds): Promise<void> {
    const bookIds = typeof ids === 'string' ? { simpleId: ids } : ids
    if (!bookIds?.simpleId?.trim()) {
      return
    }
    await patchResourceSettings(this.storage, bookIds, 'flow', undefined)
  }
}
