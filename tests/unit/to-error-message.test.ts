import { describe, expect, it } from 'vitest'
import { toErrorMessage } from '@/lib/toErrorMessage'

describe('toErrorMessage', () => {
  it('reads Error.message', () => {
    expect(toErrorMessage(new Error('Unable to access the file'))).toBe('Unable to access the file')
  })

  it('reads a worker failure payload', () => {
    expect(
      toErrorMessage({
        eventId: '1',
        state: 'ERROR',
        error: 'Unsupported hash data type',
      }),
    ).toBe('Unsupported hash data type')
  })

  it('reads a Capacitor-style { message, code } rejection', () => {
    expect(toErrorMessage({ message: 'File does not exist', code: 'OS-PLUG-FILE-0008' })).toBe(
      'File does not exist',
    )
  })

  it('does not stringify a plain object as [object Object]', () => {
    expect(toErrorMessage({ eventId: '1', state: 'FAIL' })).toBe('Unknown error')
    expect(toErrorMessage({ eventId: '1', state: 'FAIL' })).not.toBe('[object Object]')
  })
})
