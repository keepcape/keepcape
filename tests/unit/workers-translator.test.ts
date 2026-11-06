import { describe, expect, it } from 'vitest'
import { serializeTranslateOptionsForCacheKey, TranslateOptions } from '@/services/translator'

describe('serializeTranslateOptionsForCacheKey', () => {
  it('serializes empty options as {}', () => {
    expect(serializeTranslateOptionsForCacheKey()).toBe('{}')
  })

  it('sorts keys for a stable cache key', () => {
    const options = new TranslateOptions()
    options.model = 'gpt'
    options.type = 'ai'
    expect(serializeTranslateOptionsForCacheKey(options)).toBe('{"model":"gpt","type":"ai"}')
  })
})
