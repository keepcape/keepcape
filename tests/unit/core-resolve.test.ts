import { Reader } from '@foxycape/core/kernal'
import { describe, expect, it } from 'vitest'

describe('core resolve', () => {
  it('exports Reader from @foxycape/core/kernal', () => {
    expect(Reader).toBeTypeOf('function')
  })
})
