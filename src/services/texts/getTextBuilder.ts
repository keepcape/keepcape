import type { IFileParser } from '@foxycape/core/kernal'
import type { ITextBuilder } from './ITextBuilder'

export type TextBuilderOptions = {
  simpleId?: string
}

export type TextBuilderFactory = (fileParser: IFileParser) => ITextBuilder | null

type RegisterTextBuilderFactoryOptions = {
  fallback?: boolean
}

type SpineCacheableBuilder = ITextBuilder & {
  setSpineCacheKey?: (simpleId?: string) => void | Promise<void>
}

let cache = new WeakMap<IFileParser, ITextBuilder>()
const specificFactories: TextBuilderFactory[] = []
let fallbackFactory: TextBuilderFactory | null = null

export const registerTextBuilderFactory = (
  factory: TextBuilderFactory,
  options?: RegisterTextBuilderFactoryOptions,
): void => {
  if (options?.fallback) {
    fallbackFactory = factory
    return
  }
  if (!specificFactories.includes(factory)) {
    specificFactories.push(factory)
  }
}

const applySpineCacheKey = async (builder: ITextBuilder, simpleId?: string) => {
  const next = simpleId?.trim()
  if (!next) {
    return
  }
  await (builder as SpineCacheableBuilder).setSpineCacheKey?.(next)
}

const createBuilder = (fileParser: IFileParser): ITextBuilder => {
  for (const factory of specificFactories) {
    const builder = factory(fileParser)
    if (builder) {
      return builder
    }
  }
  const fallback = fallbackFactory?.(fileParser)
  if (fallback) {
    return fallback
  }
  throw new Error(`No text builder registered for extension ${fileParser.extension ?? ''}`)
}

export const getTextBuilder = async (
  fileParser: IFileParser,
  options?: TextBuilderOptions,
): Promise<ITextBuilder> => {
  const existing = cache.get(fileParser)
  if (existing) {
    await applySpineCacheKey(existing, options?.simpleId)
    return existing
  }
  const builder = createBuilder(fileParser)
  await applySpineCacheKey(builder, options?.simpleId)
  cache.set(fileParser, builder)
  return builder
}

export const resetTextBuilders = () => {
  cache = new WeakMap()
}
